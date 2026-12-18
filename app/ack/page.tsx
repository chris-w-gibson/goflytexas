import Link from 'next/link';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import {
  addLeadNote,
  archiveLead,
  deleteLead,
  getLeadByContactToken,
  markContactedByToken,
  setFollowUp,
  unarchiveLead,
  updateLeadStatus,
  type LeadStatus,
} from '@/lib/leads';
import { formatDuration, responseState } from '@/lib/followup';
import {
  FOLLOW_THROUGH,
  JUNK_OUTCOME,
  OUTCOME_OPTIONS,
  STATUS_LABELS,
  ackDone,
  composeJunkNote,
  composeReachedOutNote,
  isJunk,
} from '@/lib/outcomes';
import { clearLeadJunk, markLeadJunk, ownerOf } from '@/lib/rotationStore';
import { junkWords, turnBackForJunk } from '@/lib/rotation';
import { PIPELINE_STATUSES } from '@/lib/leadFilters';
import { centralDateTime } from '@/lib/centralTime';
import { flightInterestLabel } from '@/lib/constants';
import { showPhone } from '@/lib/voice/phone';
import {
  followUpAfterTouch,
  followUpState,
  pickedValue,
  remindPlan,
  remindWords,
} from '@/lib/followUpReminder';

// "I've reached out" from the owner notification email (Jim 2026-08-31):
// multi-select what actually happened, add a note, say who did it — all of it
// lands on the lead sheet in admin as a note, and the first touch stamps the
// response time. GET only shows the form; the POST records (mail scanners).
//
// Jim 2026-12-02: the lead email's quick answers open this page with that box
// ticked (`?did=voicemail`); the interest has its own line; and a follow-up
// reminder can be set here ("just like the iPhone follow up"), which emails the
// lead back to whoever holds it when the time comes. No sign-in, as before.
//
// Jim 2026-12-16 (Suggestions): a "junk" answer, which archives the lead and gives
// the turn back to whoever it went to; and, once the touch is saved, the status box
// from the lead sheet (set status, archive), so a booking can be marked without
// signing in. Every button here is a POST, so a mail scanner opening the link
// changes nothing.
//
// 2026-12-17 (Jim was asked in the Suggestions tab whether Delete belongs here too;
// Chris: yes): Delete sits beside Archive and on a junk lead, behind the same tick
// the lead sheet asks for. It gives no turn back: the junk answer does that.
export const dynamic = 'force-dynamic';
export const metadata = { robots: { index: false, follow: false } };

async function ackAction(formData: FormData) {
  'use server';
  const token = String(formData.get('token') ?? '');
  if (!token) return;
  const author = String(formData.get('author') ?? '').trim() || 'Unknown';
  const outcomes = formData.getAll('outcome').map(String);
  const note = String(formData.get('note') ?? '');
  const now = new Date();
  if (isJunk(outcomes)) {
    // Nobody was reached: no response time is stamped and no reminder is set.
    const junk = await getLeadByContactToken(token);
    if (!junk) return;
    const r = await markLeadJunk(junk.id, now);
    if (r.marked) {
      await addLeadNote({ leadId: junk.id, authorName: author, body: composeJunkNote(junkWords(r.back), note) });
    }
    revalidateLeads();
    redirect(`${pageFor(token)}&done=${r.marked ? `junk&turn=${r.back?.list ?? 'none'}` : 'junk-already'}`);
  }
  const plan = remindPlan(String(formData.get('remindAt') ?? ''), formData.get('remindClear') === '1', now);
  const lead = await markContactedByToken(token);
  if (lead) {
    await addLeadNote({
      leadId: lead.id,
      authorName: author,
      body: composeReachedOutNote(
        outcomes,
        Object.fromEntries(FOLLOW_THROUGH.map((q) => [q.id, String(formData.get(q.id) ?? '')])),
        note,
        plan.kind === 'set' ? remindWords(plan.at) : null,
      ),
    });
    const next = followUpAfterTouch(lead.followUpAt, plan, now);
    if (next.change) await setFollowUp(lead.id, next.at, author);
  }
  revalidateLeads();
  redirect(`${pageFor(token)}&saved=1${plan.kind === 'bad' ? '&remind=bad' : ''}`);
}

function pageFor(token: string): string {
  return `/ack?token=${encodeURIComponent(token)}`;
}

function revalidateLeads() {
  revalidatePath('/admin');
  revalidatePath('/admin/leads');
}

/** "Set status" in the status box: the same change the lead sheet's Update button makes. */
async function statusAction(formData: FormData) {
  'use server';
  const token = String(formData.get('token') ?? '');
  const status = String(formData.get('status') ?? '');
  const lead = token ? await getLeadByContactToken(token) : undefined;
  if (!lead) return;
  if (!(PIPELINE_STATUSES as readonly string[]).includes(status)) redirect(`${pageFor(token)}&done=bad-status`);
  await updateLeadStatus(lead.id, status as LeadStatus);
  revalidateLeads();
  redirect(`${pageFor(token)}&done=status-${status}`);
}

/** "Archive" / "Unarchive" in the status box. */
async function archiveAction(formData: FormData) {
  'use server';
  const token = String(formData.get('token') ?? '');
  const lead = token ? await getLeadByContactToken(token) : undefined;
  if (!lead) return;
  const back = formData.get('to') === 'active';
  if (back) await unarchiveLead(lead.id);
  else await archiveLead(lead.id);
  revalidateLeads();
  redirect(`${pageFor(token)}&done=${back ? 'unarchived' : 'archived'}`);
}

/** "Not junk": the mark and the archive come off; a turn given back and not yet used is taken away again. */
async function notJunkAction(formData: FormData) {
  'use server';
  const token = String(formData.get('token') ?? '');
  const lead = token ? await getLeadByContactToken(token) : undefined;
  if (!lead) return;
  if (await clearLeadJunk(lead.id)) {
    await addLeadNote({
      leadId: lead.id,
      authorName: String(formData.get('author') ?? '').trim() || 'Unknown',
      body: 'Not junk after all: the junk mark is off and the lead is back on the working list.',
    });
  }
  revalidateLeads();
  redirect(`${pageFor(token)}&done=not-junk`);
}

/** "Delete": gone for good, with its notes. The same tick the lead sheet asks for; no turn comes back. */
async function deleteAction(formData: FormData) {
  'use server';
  const token = String(formData.get('token') ?? '');
  const lead = token ? await getLeadByContactToken(token) : undefined;
  if (!lead) return;
  if (formData.get('confirm') !== 'on') redirect(`${pageFor(token)}&done=delete-unticked`);
  await deleteLead(lead.id);
  // The page asks for no sign-in, so this line is the only record of where the delete came from.
  console.log(`[ack] lead ${lead.id} deleted from the email page`);
  revalidateLeads();
  redirect('/ack?done=deleted');
}

function DeleteForm({ token, why }: { token: string; why: string }) {
  return (
    <form
      action={deleteAction}
      data-testid="ack-delete"
      className="flex flex-wrap items-center gap-3 pt-3 border-t border-slate-200"
    >
      <input type="hidden" name="token" value={token} />
      <label className="flex items-center gap-2 text-sm text-slate-700">
        <input type="checkbox" name="confirm" required className="h-4 w-4 rounded border-slate-300" />
        Yes, delete this lead for good
      </label>
      <button
        type="submit"
        className="border border-red-600 text-red-700 px-4 py-2 rounded-lg text-sm font-medium hover:bg-red-50"
      >
        Delete
      </button>
      <span className="text-xs text-slate-500">{why}</span>
    </form>
  );
}

export default async function AckPage({
  searchParams,
}: {
  searchParams?: { token?: string; saved?: string; did?: string; remind?: string; done?: string; turn?: string };
}) {
  const token = searchParams?.token;
  const lead = token ? await getLeadByContactToken(token).catch(() => undefined) : undefined;

  if (!lead && searchParams?.done === 'deleted') {
    return (
      <Layout>
        <h1 className="text-2xl font-bold mb-2" data-testid="ack-deleted">
          Lead deleted
        </h1>
        <p className="text-slate-600">
          The lead and its notes are gone for good. The link in that email no longer opens anything. The rest are
          in the <Link href="/admin/leads" className="text-sky-700 hover:underline">admin console</Link>.
        </p>
      </Layout>
    );
  }

  if (!lead) {
    return (
      <Layout>
        <h1 className="text-2xl font-bold mb-2">Link not recognised</h1>
        <p className="text-slate-600">
          This acknowledge link is missing or no longer valid. Open the lead in the{' '}
          <Link href="/admin/leads" className="text-sky-700 hover:underline">admin console</Link>{' '}
          instead.
        </p>
      </Layout>
    );
  }

  const state = responseState(lead);
  // The lead went to one person (Jim 2026-11-22), so their name is filled in.
  const owner = await ownerOf(lead).catch(() => null);
  const saved = searchParams?.saved === '1';
  // A quick answer tapped in the lead email arrives as ?did=<outcome>: that box
  // starts ticked. Nothing is recorded until the form is saved.
  const did = OUTCOME_OPTIONS.some((o) => o.id === searchParams?.did) ? searchParams?.did : undefined;
  const now = new Date();
  const followUp = followUpState(lead.followUpAt, now);
  // What a button on this page just did (`?done=`). The junk line names whose turn came back.
  const turn = searchParams?.turn;
  const done =
    searchParams?.done === 'junk'
      ? {
          tone: 'ok' as const,
          text: junkWords(owner && (turn === 'regular' || turn === 'soft') ? { name: owner.name, list: turn } : null),
        }
      : ackDone(searchParams?.done);
  const doneLine = done ? (
    <div
      role={done.tone === 'ok' ? 'status' : 'alert'}
      data-testid="ack-done"
      className={`mb-4 rounded-lg border px-4 py-3 text-sm ${
        done.tone === 'ok' ? 'bg-green-50 border-green-200 text-green-800' : 'bg-amber-50 border-amber-200 text-amber-900'
      }`}
    >
      {done.text}
    </div>
  ) : null;

  if (lead.junkAt) {
    return (
      <Layout>
        {doneLine}
        <h1 className="text-2xl font-bold mb-1">{lead.name}</h1>
        <p className="text-slate-600 text-sm mb-4">
          {[showPhone(lead.phone), lead.email].filter(Boolean).join(' · ')}
        </p>
        <p className="text-sm text-slate-800 mb-4" data-testid="ack-junk">
          Marked as junk {centralDateTime(lead.junkAt)}. It is archived: off the working list and out of the
          follow-ups.
        </p>
        <form action={notJunkAction} className="flex flex-wrap items-center gap-3">
          <input type="hidden" name="token" value={lead.contactToken} />
          <input type="hidden" name="author" value={owner?.name ?? ''} />
          <button
            type="submit"
            className="border border-slate-400 text-slate-800 px-4 py-2 rounded-lg text-sm font-medium hover:bg-slate-50"
          >
            Not junk: put it back
          </button>
          <span className="text-xs text-slate-500">Marked by mistake? This puts the lead back on the working list.</span>
        </form>
        <div className="mt-4">
          <DeleteForm
            token={lead.contactToken}
            why="Takes it out of the archive too, with its notes. It cannot be brought back."
          />
        </div>
      </Layout>
    );
  }

  // Jim 2026-12-16: once the touch is saved, the status can be set here without signing in.
  const showStatus = saved || !!done || state.kind === 'responded';

  return (
    <Layout>
      {doneLine}
      {saved ? (
        <div className="mb-4 rounded-lg bg-green-50 border border-green-200 px-4 py-3 text-sm text-green-800">
          Saved — the note is on the lead sheet in{' '}
          <Link href={`/admin/leads/${lead.id}`} className="underline">admin</Link>.
        </div>
      ) : null}
      {saved && searchParams?.remind === 'bad' ? (
        <div
          role="alert"
          data-testid="remind-bad"
          className="mb-4 rounded-lg bg-amber-50 border border-amber-200 px-4 py-3 text-sm text-amber-900"
        >
          No reminder was set: the day and time picked had already passed. Pick it again below.
        </div>
      ) : null}
      {state.kind === 'responded' ? (
        <p
          data-testid="reached-out-mark"
          className="inline-block mb-3 rounded-lg bg-green-700 text-white border-2 border-blue-700 px-3 py-1.5 text-sm font-semibold"
        >
          &#10003; Reached out
        </p>
      ) : null}
      {showStatus ? (
        <section
          data-testid="ack-status"
          className="mb-5 rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3"
          aria-label="Where this lead stands"
        >
          <h2 className="text-sm font-semibold">Where does {lead.name} stand now?</h2>
          <form action={statusAction} className="flex flex-wrap items-center gap-3">
            <input type="hidden" name="token" value={lead.contactToken} />
            <label htmlFor="ack-status-pick" className="text-sm font-medium">
              Set status:
            </label>
            <select
              id="ack-status-pick"
              name="status"
              defaultValue={lead.status}
              className="border border-slate-300 rounded px-2 py-1.5 text-sm bg-white"
            >
              {PIPELINE_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABELS[s]}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="bg-navy-900 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-navy-800"
            >
              Update
            </button>
          </form>
          <form action={archiveAction} className="flex flex-wrap items-center gap-3">
            <input type="hidden" name="token" value={lead.contactToken} />
            {lead.archivedAt ? <input type="hidden" name="to" value="active" /> : null}
            <button
              type="submit"
              className="border border-slate-400 text-slate-800 px-4 py-2 rounded-lg text-sm font-medium hover:bg-white"
            >
              {lead.archivedAt ? 'Unarchive' : 'Archive'}
            </button>
            <span className="text-xs text-slate-500">
              {lead.archivedAt
                ? `Archived ${centralDateTime(lead.archivedAt)}. This puts it back on the working list.`
                : 'Settled: off the working list and out of the follow-ups.'}
            </span>
          </form>
          <DeleteForm
            token={lead.contactToken}
            why="For a fake or test lead. Its notes go with it and it cannot be brought back. Someone selling something? Use the junk answer below: that gives the turn back."
          />
        </section>
      ) : null}
      <h1 className="text-2xl font-bold mb-1">Reached out to {lead.name}?</h1>
      <p className="text-slate-600 text-sm mb-2">
        {[showPhone(lead.phone), lead.email].filter(Boolean).join(' · ')}
      </p>
      <p className="text-sm mb-3" data-testid="ack-interest">
        <span className="text-slate-500">Interested in</span>{' '}
        <strong className="text-navy-900">{flightInterestLabel(lead.flightInterest)}</strong>
      </p>
      {state.kind === 'responded' ? (
        <p className="text-sm mb-4 text-green-800">
          First reached {formatDuration(state.ms)} after they came in — log any further
          touches below.
        </p>
      ) : state.kind === 'waiting' ? (
        <p className={`text-sm mb-4 ${state.slow ? 'text-red-700' : 'text-slate-600'}`}>
          Came in {formatDuration(state.ms)} ago.
        </p>
      ) : null}
      <form action={ackAction} className="space-y-4">
        <input type="hidden" name="token" value={lead.contactToken} />
        <fieldset>
          <legend className="text-sm font-semibold mb-2">What happened? (pick all that apply)</legend>
          <div className="space-y-2">
            {OUTCOME_OPTIONS.map((o) => (
              <label key={o.id} className="flex items-center gap-2.5 text-sm text-slate-800">
                <input
                  type="checkbox"
                  name="outcome"
                  value={o.id}
                  defaultChecked={o.id === did}
                  className="h-4 w-4 rounded border-slate-300 text-green-700 focus:ring-green-600"
                />
                {o.label}
              </label>
            ))}
            <label
              className="flex items-start gap-2.5 text-sm text-slate-800 border-t border-slate-200 pt-2 mt-1"
              data-testid="ack-junk-pick"
            >
              <input
                type="checkbox"
                name="outcome"
                value={JUNK_OUTCOME.id}
                className="h-4 w-4 mt-0.5 rounded border-slate-300 text-red-700 focus:ring-red-600"
              />
              <span>
                {JUNK_OUTCOME.label}
                <span className="block text-xs text-slate-500">
                  Saving with this ticked archives the lead
                  {owner && turnBackForJunk(lead) ? ` and gives ${owner.name} the turn back` : ''}. Nothing else on this
                  page is recorded.
                </span>
              </span>
            </label>
          </div>
        </fieldset>
        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold mb-1">
            Where does it stand? <span className="font-normal text-slate-500">(answer what applies)</span>
          </legend>
          {FOLLOW_THROUGH.map((q) => (
            <div key={q.id}>
              <label htmlFor={`ack-${q.id}`} className="block text-sm text-slate-800 mb-1">
                {q.ask}
              </label>
              <input
                id={`ack-${q.id}`}
                name={q.id}
                maxLength={300}
                placeholder={q.hint}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
              />
            </div>
          ))}
        </fieldset>
        <fieldset data-testid="ack-remind">
          <legend className="text-sm font-semibold mb-1">Remind me to follow up</legend>
          <p className="text-xs text-slate-500 mb-2" data-testid="ack-remind-words">
            {followUp.kind === 'none'
              ? 'Pick the day and the time. When it comes, this lead is emailed back to whoever holds it. Leave it empty for no reminder.'
              : followUp.kind === 'ahead'
                ? `A reminder is set for ${followUp.words}${lead.followUpSetBy ? ` (by ${lead.followUpSetBy})` : ''}. Pick a new day and time to move it, or leave this empty to keep it.`
                : `The reminder for ${followUp.words} has come. Saving this clears it unless you pick a new day and time.`}
          </p>
          <div className="space-y-2">
            <div>
              <label htmlFor="ack-remind-at" className="block text-sm text-slate-800 mb-1">
                Remind me on this day at this time{' '}
                <span className="text-slate-500">(Central, optional)</span>
              </label>
              <input
                id="ack-remind-at"
                type="datetime-local"
                name="remindAt"
                min={pickedValue(now)}
                className="border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
              />
            </div>
            {followUp.kind === 'ahead' ? (
              <label className="flex items-center gap-2.5 text-sm text-slate-800">
                <input type="checkbox" name="remindClear" value="1" className="h-4 w-4 rounded border-slate-300" />
                Clear the reminder
              </label>
            ) : null}
          </div>
        </fieldset>
        <div>
          <label htmlFor="ack-note" className="block text-sm font-semibold mb-1">
            Anything else? <span className="font-normal text-slate-500">(optional)</span>
          </label>
          <textarea
            id="ack-note"
            name="note"
            rows={2}
            maxLength={2000}
            className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label htmlFor="ack-author" className="block text-sm font-semibold mb-1">
            Your name
          </label>
          <input
            id="ack-author"
            name="author"
            required
            maxLength={80}
            defaultValue={owner?.name ?? ''}
            placeholder="So the lead sheet shows who reached out"
            className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
          />
        </div>
        <button
          type="submit"
          className={
            state.kind === 'responded'
              ? 'bg-green-700 text-white border-2 border-blue-700 px-5 py-3 rounded-lg font-semibold hover:bg-green-800 w-full'
              : 'bg-white text-blue-700 border-2 border-blue-700 px-5 py-3 rounded-lg font-semibold hover:bg-blue-50 w-full'
          }
        >
          {state.kind === 'responded' ? 'Save another note' : <>Save — I&rsquo;ve reached out</>}
        </button>
      </form>
      <p className="text-slate-500 text-xs mt-3">
        This adds the note to the lead in the dashboard
        {state.kind === 'responded' ? '.' : ' and stamps the first-response time.'} No sign-in is
        needed, and nothing is sent to the customer.
      </p>
    </Layout>
  );
}

function Layout({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <div className="bg-white rounded-lg shadow border border-slate-200 max-w-lg w-full p-8">
        {children}
        <hr className="my-6 border-slate-200" />
        <p className="text-xs text-slate-500">GoFlyTexas · lead follow-through</p>
      </div>
    </main>
  );
}

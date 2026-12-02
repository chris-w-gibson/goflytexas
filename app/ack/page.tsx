import Link from 'next/link';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { addLeadNote, getLeadByContactToken, markContactedByToken, setFollowUp } from '@/lib/leads';
import { formatDuration, responseState } from '@/lib/followup';
import { FOLLOW_THROUGH, OUTCOME_OPTIONS, composeReachedOutNote } from '@/lib/outcomes';
import { ownerOf } from '@/lib/rotationStore';
import { flightInterestLabel } from '@/lib/constants';
import { showPhone } from '@/lib/voice/phone';
import {
  followUpAfterTouch,
  followUpState,
  pickedValue,
  remindChoices,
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
  const plan = remindPlan(String(formData.get('remind') ?? 'none'), String(formData.get('remindAt') ?? ''), now);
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
  revalidatePath('/admin');
  revalidatePath('/admin/leads');
  redirect(`/ack?token=${encodeURIComponent(token)}&saved=1${plan.kind === 'bad' ? '&remind=bad' : ''}`);
}

export default async function AckPage({
  searchParams,
}: {
  searchParams?: { token?: string; saved?: string; did?: string; remind?: string };
}) {
  const token = searchParams?.token;
  const lead = token ? await getLeadByContactToken(token).catch(() => undefined) : undefined;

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
  const choices = remindChoices(now);
  const followUp = followUpState(lead.followUpAt, now);

  return (
    <Layout>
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
          <p className="text-xs text-slate-500 mb-2">
            {followUp.kind === 'none'
              ? 'When the time comes, this lead is emailed back to whoever holds it. Times are Central.'
              : followUp.kind === 'ahead'
                ? `A reminder is set for ${followUp.words}${lead.followUpSetBy ? ` (by ${lead.followUpSetBy})` : ''}. Pick a new time to move it.`
                : `The reminder for ${followUp.words} has come. Saving this clears it unless you pick a new time.`}
          </p>
          <div className="space-y-2">
            <label className="flex items-center gap-2.5 text-sm text-slate-800">
              <input type="radio" name="remind" value="none" defaultChecked className="h-4 w-4 border-slate-300" />
              {followUp.kind === 'ahead' ? 'Leave it as it is' : 'No reminder'}
            </label>
            {choices.map((c) => (
              <label key={c.id} className="flex items-center gap-2.5 text-sm text-slate-800">
                <input type="radio" name="remind" value={c.id} className="h-4 w-4 border-slate-300" />
                <span>
                  {c.label} <span className="text-slate-500">· {remindWords(c.at)}</span>
                </span>
              </label>
            ))}
            <label className="flex flex-wrap items-center gap-2.5 text-sm text-slate-800">
              <input type="radio" name="remind" value="pick" className="h-4 w-4 border-slate-300" />
              <span>Pick a day and time</span>
              <input
                type="datetime-local"
                name="remindAt"
                min={pickedValue(now)}
                aria-label="Day and time to follow up"
                className="border border-slate-300 rounded-lg px-2 py-1 text-sm"
              />
            </label>
            {followUp.kind === 'ahead' ? (
              <label className="flex items-center gap-2.5 text-sm text-slate-800">
                <input type="radio" name="remind" value="clear" className="h-4 w-4 border-slate-300" />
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

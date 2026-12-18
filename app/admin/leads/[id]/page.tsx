import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  archiveLeadAction,
  callBackAction,
  deleteLeadAction,
  markJunkAction,
  notJunkAction,
  setOwnerAction,
  setReminderAction,
  setSubscriptionAction,
  unarchiveLeadAction,
  updateStatusAction,
} from '@/app/admin/actions';
import { getLeadById } from '@/lib/leads';
import { PIPELINE_STATUSES, STATUS_LABELS, statusBadgeClass, statusLabel, subscriptionLabel } from '@/lib/leadFilters';
import { ackDone } from '@/lib/outcomes';
import { handOverWords } from '@/lib/handOver';
import { formatDuration, responseState } from '@/lib/followup';
import { NotesSection } from './NotesSection';
import { CallsSection } from './CallsSection';
import { flightInterestLabel } from '@/lib/constants';
import { getSessionFromCookies } from '@/lib/auth';
import { ownerNames } from '@/lib/rotationStore';
import { junkWords, turnBackForJunk } from '@/lib/rotation';
import { asc, eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { users } from '@/lib/db/schema';
import { centralDateTime } from '@/lib/centralTime';
import { callbackOn, callbackRefusalWords, cellEnding, type CallbackRefusal } from '@/lib/voice/callback';
import { callbackStaff } from '@/lib/voice/callbackStore';
import { showPhone, telHref } from '@/lib/voice/phone';
import { followUpState, pickedValue, remindDoneWords } from '@/lib/followUpReminder';

export const dynamic = 'force-dynamic';

// Subscription is its own toggle now (Jim 2026-09-24), not a status.
const STATUSES = PIPELINE_STATUSES;

const CALLBACK_REFUSALS: readonly CallbackRefusal[] = [
  'off',
  'no_line',
  'no_customer_phone',
  'no_person',
  'no_cell',
  'own_number',
  'in_progress',
  'failed',
];

export default async function LeadDetailPage({
  params,
  searchParams,
}: {
  params: { id: string };
  searchParams?: { callback?: string; junk?: string; remind?: string; saved?: string; handed?: string };
}) {
  const lead = await getLeadById(params.id);
  if (!lead) notFound();
  const [session, names, takers] = await Promise.all([
    getSessionFromCookies(),
    ownerNames(),
    db.select({ id: users.id, name: users.name }).from(users).where(eq(users.disabled, false)).orderBy(asc(users.name)),
  ]);
  const ownerName = lead.ownerId ? names.get(lead.ownerId) : undefined;
  // Calling back through our line rings the cell of whoever is signed in.
  const throughLine = callbackOn() && !!session && !!lead.phone;
  const me = throughLine ? await callbackStaff(session.uid).catch(() => null) : null;
  const callbackPlaced = searchParams?.callback === 'placed';
  const callbackRefused = CALLBACK_REFUSALS.find((r) => r === searchParams?.callback);
  // What the reminder box just did (`?remind=`).
  const now = new Date();
  const followUp = followUpState(lead.followUpAt, now);
  const remindSaid = remindDoneWords(searchParams?.remind, lead.followUpAt);
  // What "Hand over" just did (`?handed=`), and whether the person was emailed.
  const handedSaid = handOverWords(searchParams?.handed, ownerName ?? null);
  // What the status control just did (`?saved=status-…`). Only its own lines are read here.
  const statusSaid = searchParams?.saved?.startsWith('status-') ? ackDone(searchParams.saved) : null;
  // What "Mark as junk" / "Not junk" just did (`?junk=`).
  const junk = searchParams?.junk;
  const junkNotice =
    junk === 'regular' || junk === 'soft'
      ? junkWords(ownerName ? { name: ownerName, list: junk } : null)
      : junk === 'none'
        ? junkWords(null)
        : junk === 'already'
          ? 'This lead was already marked as junk. Nothing changed.'
          : junk === 'off'
            ? 'Saved. The junk mark is off and the lead is back on the working list.'
            : null;

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <Link href="/admin" className="text-sky-700 hover:underline text-sm">← Back to leads</Link>
        <h1 className="text-2xl font-bold mt-2">{lead.name}</h1>
        {lead.soft && (
          <p className="mt-1 text-sm text-slate-600" data-testid="lead-soft">
            <span className="inline-block text-xs bg-slate-200 text-slate-700 rounded px-1.5 py-0.5 mr-1.5">Soft lead</span>
            The phone assistant took this call; its summary says whether they want a call back. It did not use anyone&apos;s
            turn for a regular lead.
          </p>
        )}
        <p className="text-slate-500 text-sm">
          Added {centralDateTime(lead.createdAt)} via {lead.source}
        </p>
      </div>

      {junkNotice ? (
        <p
          role="status"
          data-testid="junk-notice"
          className="rounded-lg bg-green-50 border border-green-200 px-4 py-3 text-sm text-green-800"
        >
          {junkNotice}
        </p>
      ) : null}

      {lead.junkAt ? (
        <div
          className="rounded-lg bg-amber-50 border border-amber-200 px-4 py-3 text-sm text-amber-900 flex items-center justify-between gap-3"
          data-testid="lead-junk"
        >
          <span>
            Marked as junk {centralDateTime(lead.junkAt)}: someone selling something or telemarketing. Archived, off the
            working list.
          </span>
          <form action={notJunkAction}>
            <input type="hidden" name="id" value={lead.id} />
            <button type="submit" className="text-sky-700 hover:underline font-medium whitespace-nowrap">
              Not junk
            </button>
          </form>
        </div>
      ) : lead.archivedAt ? (
        <div className="rounded-lg bg-slate-100 border border-slate-200 px-4 py-3 text-sm text-slate-700 flex items-center justify-between gap-3">
          <span>Archived {centralDateTime(lead.archivedAt)} — settled, off the working list.</span>
          <form action={unarchiveLeadAction}>
            <input type="hidden" name="id" value={lead.id} />
            <button type="submit" className="text-sky-700 hover:underline font-medium">
              Unarchive
            </button>
          </form>
        </div>
      ) : null}

      <div className="bg-white rounded-lg border border-slate-200 p-6 space-y-3 text-sm">
        <Row label="Email">{lead.email ? <a href={`mailto:${lead.email}`} className="text-sky-700 hover:underline">{lead.email}</a> : <span className="text-slate-400">— (phone only)</span>}</Row>
        <Row label="Phone">
          <span className="inline-flex flex-wrap items-center gap-3">
            {lead.phone ? <a href={telHref(lead.phone) ?? `tel:${lead.phone}`} className="text-sky-700 hover:underline">{showPhone(lead.phone)}</a> : '—'}
            {throughLine ? (
              <form action={callBackAction} className="inline-flex items-center gap-2" data-testid="callback-form">
                <input type="hidden" name="id" value={lead.id} />
                <button
                  type="submit"
                  className="border border-navy-900 text-navy-900 px-2 py-1 rounded text-xs font-medium hover:bg-slate-50"
                >
                  Call through our line
                </button>
                <span className="text-xs text-slate-500">
                  {cellEnding(me?.phone)
                    ? `Rings your cell (ending ${cellEnding(me?.phone)}); press 1 and we ring them.`
                    : 'Needs your cell saved on Users.'}
                </span>
              </form>
            ) : null}
          </span>
          {callbackPlaced ? (
            <span className="block text-xs text-green-800 mt-1" data-testid="callback-notice">
              Ringing your cell now. Pick up and press 1, and we ring {lead.name}.
            </span>
          ) : callbackRefused ? (
            <span className="block text-xs text-amber-800 mt-1" data-testid="callback-notice">
              {callbackRefusalWords(callbackRefused, me?.name)}
            </span>
          ) : null}
        </Row>
        <Row label="Interest">{lead.flightInterest ? flightInterestLabel(lead.flightInterest) : '—'}</Row>
        <Row label="Preferred contact">{lead.preferredContact ?? 'email'}</Row>
        <Row label="Went to">
          <span className="inline-flex flex-wrap items-center gap-3" data-testid="lead-owner">
            {ownerName ? (
              <span>
                <strong className="text-navy-900">{ownerName}</strong>
                {lead.assignedAt ? (
                  <span className="text-slate-500"> · {centralDateTime(lead.assignedAt)}</span>
                ) : null}
              </span>
            ) : (
              <span className="text-slate-400">Nobody. The shared inbox has it.</span>
            )}
            {session ? (
              <form action={setOwnerAction} className="inline-flex items-center gap-2">
                <input type="hidden" name="id" value={lead.id} />
                <select
                  name="ownerId"
                  defaultValue={lead.ownerId ?? ''}
                  aria-label="Hand this lead to"
                  className="border border-slate-300 rounded px-2 py-1 text-xs bg-white"
                >
                  <option value="">Nobody</option>
                  {takers.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
                <button type="submit" className="text-xs text-sky-700 hover:underline">
                  Hand over
                </button>
              </form>
            ) : null}
          </span>
          {handedSaid ? (
            <span
              role="status"
              data-testid="handed-notice"
              className={`block text-xs mt-1 ${handedSaid.tone === 'ok' ? 'text-green-800' : 'text-amber-800'}`}
            >
              {handedSaid.text}
            </span>
          ) : null}
        </Row>
        <Row label="Status">
          <span className="inline-flex flex-wrap items-center gap-3">
            <span
              className={`inline-block rounded px-2 py-0.5 text-xs font-medium ${statusBadgeClass(lead.status)}`}
              data-testid="lead-status-now"
            >
              {statusLabel(lead.status)}
            </span>
            <a href="#actions" className="text-xs text-sky-700 hover:underline">
              Change it
            </a>
          </span>
        </Row>
        <Row label="Subscribed">
          <span className="inline-flex items-center gap-3">
            <span
              className={`inline-block rounded px-2 py-0.5 text-xs font-medium ${
                lead.unsubscribed ? 'bg-slate-200 text-slate-600' : 'bg-green-50 text-green-800'
              }`}
            >
              {subscriptionLabel(lead)}
            </span>
            <form action={setSubscriptionAction}>
              <input type="hidden" name="id" value={lead.id} />
              <input type="hidden" name="subscribed" value={lead.unsubscribed ? 'yes' : 'no'} />
              <button type="submit" className="text-xs text-sky-700 hover:underline">
                {lead.unsubscribed ? 'Resubscribe' : 'Unsubscribe'}
              </button>
            </form>
          </span>
        </Row>
        <Row label="First response"><FirstResponse lead={lead} /></Row>
        <Row label="Last contacted">{lead.lastContactedAt ? centralDateTime(lead.lastContactedAt) : '—'}</Row>
        <Row label="Follow up">
          {(() => {
            const f = followUp;
            return (
              <span className="inline-flex flex-wrap items-center gap-3" data-testid="lead-follow-up">
                {f.kind === 'none' ? (
                  <span className="text-slate-400">No reminder set</span>
                ) : (
                  <span className={f.kind === 'due' ? 'font-semibold text-red-700' : 'font-medium text-navy-900'}>
                    {f.kind === 'due' ? `Was due ${f.words}` : f.words}
                    {lead.followUpSetBy ? <span className="font-normal text-slate-500"> · set by {lead.followUpSetBy}</span> : null}
                  </span>
                )}
                <a href="#actions" className="text-xs text-sky-700 hover:underline">
                  {f.kind === 'none' ? 'Set a reminder' : 'Move or clear it'}
                </a>
                <a href={`/ack?token=${lead.contactToken}`} className="text-xs text-sky-700 hover:underline">
                  Log a touch
                </a>
              </span>
            );
          })()}
        </Row>
        <div className="pt-3 border-t border-slate-100">
          <div className="text-xs uppercase tracking-wide text-slate-500 mb-1">Message</div>
          <div className="whitespace-pre-wrap text-slate-800">{lead.message || <em className="text-slate-400">No message</em>}</div>
        </div>
      </div>

      <div id="actions" className="bg-white rounded-lg border border-slate-200 p-6 space-y-4 scroll-mt-4">
        <h2 className="font-semibold">Actions</h2>

        {/* Jim 2026-12-17: one status control showing the latest status, in place of "Mark
            contacted (now)" and "Set status" ("something makes me feel like I need to click this
            and I do not need to click it. And what does the parentheses now mean?"). */}
        <form action={updateStatusAction} className="space-y-2" data-testid="lead-status">
          <input type="hidden" name="id" value={lead.id} />
          <div className="flex flex-wrap items-center gap-3">
            <label htmlFor="status" className="text-sm font-medium">
              Status:
            </label>
            <select
              id="status"
              name="status"
              defaultValue={lead.status}
              className="border border-slate-300 rounded px-2 py-2 text-sm bg-white font-medium"
            >
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABELS[s]}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="bg-amber-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-amber-700"
            >
              Save status
            </button>
          </div>
          <p className="text-xs text-slate-500">
            Contacted records that you reached out just now. Converted is a booking. Gave up is a lead you tried and
            got nowhere with: the weekly email to them stops.
          </p>
          {statusSaid ? (
            <p
              role="status"
              data-testid="status-notice"
              className={`rounded-lg border px-3 py-2 text-sm ${
                statusSaid.tone === 'ok' ? 'bg-green-50 border-green-200 text-green-800' : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              {statusSaid.text}
            </p>
          ) : null}
        </form>

        {/* Trent 2026-12-16 (Suggestions): "Can we add in a reminder for a follow up in this screen". */}
        <form action={setReminderAction} className="space-y-2" data-testid="lead-remind">
          <input type="hidden" name="id" value={lead.id} />
          <div className="flex flex-wrap items-center gap-3">
            <label htmlFor="lead-remind-at" className="text-sm font-medium">
              Remind me to follow up:
            </label>
            <input
              id="lead-remind-at"
              type="datetime-local"
              name="remindAt"
              min={pickedValue(now)}
              className="border border-slate-300 rounded px-2 py-1 text-sm bg-white"
            />
            <button
              type="submit"
              name="press"
              value="set"
              className="bg-navy-900 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-navy-800"
            >
              {followUp.kind === 'none' ? 'Set reminder' : 'Move reminder'}
            </button>
            {followUp.kind === 'none' ? null : (
              <button
                type="submit"
                name="press"
                value="clear"
                className="border border-slate-400 text-slate-800 px-4 py-2 rounded-lg text-sm font-medium hover:bg-slate-50"
              >
                Clear reminder
              </button>
            )}
          </div>
          <p className="text-xs text-slate-500" data-testid="lead-remind-words">
            {followUp.kind === 'none'
              ? `Pick the day and the time (Central). When it comes, this lead is emailed to ${ownerName ?? 'whoever holds it'}.`
              : followUp.kind === 'ahead'
                ? `A reminder is set for ${followUp.words}${lead.followUpSetBy ? ` (by ${lead.followUpSetBy})` : ''}. Pick a new day and time to move it.`
                : `The reminder for ${followUp.words} has come. Pick a new day and time, or clear it.`}
          </p>
          {remindSaid ? (
            <p
              role="status"
              data-testid="remind-notice"
              className={`rounded-lg border px-3 py-2 text-sm ${
                remindSaid.tone === 'ok' ? 'bg-green-50 border-green-200 text-green-800' : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              {remindSaid.text}
            </p>
          ) : null}
        </form>

        {lead.archivedAt ? null : (
          <form action={archiveLeadAction} className="flex items-center gap-3">
            <input type="hidden" name="id" value={lead.id} />
            <button
              type="submit"
              className="border border-slate-400 text-slate-800 px-4 py-2 rounded-lg text-sm font-medium hover:bg-slate-50"
            >
              Archive
            </button>
            <span className="text-xs text-slate-500">
              Settled — off the working list and out of the follow-ups. Stays subscribed until they or we unsubscribe them.
            </span>
          </form>
        )}

        {lead.junkAt ? null : (
          <form action={markJunkAction} className="flex items-center gap-3">
            <input type="hidden" name="id" value={lead.id} />
            <button
              type="submit"
              className="border border-amber-600 text-amber-800 px-4 py-2 rounded-lg text-sm font-medium hover:bg-amber-50"
            >
              Mark as junk
            </button>
            <span className="text-xs text-slate-500">
              Someone selling something or telemarketing. Archives it
              {ownerName && turnBackForJunk(lead) ? ` and gives ${ownerName} the turn back` : ''}.
            </span>
          </form>
        )}

        <form action={deleteLeadAction} className="flex flex-wrap items-center gap-3 pt-3 border-t border-slate-100">
          <input type="hidden" name="id" value={lead.id} />
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" name="confirm" className="h-4 w-4 rounded border-slate-300" />
            Yes, delete this lead for good
          </label>
          <button
            type="submit"
            className="border border-red-600 text-red-700 px-4 py-2 rounded-lg text-sm font-medium hover:bg-red-50"
          >
            Delete
          </button>
          <span className="text-xs text-slate-500">
            For fake leads the call bot created while it was being tested. Notes and call links go with it.
          </span>
        </form>
      </div>

      <NotesSection leadId={lead.id} />
      <CallsSection leadId={lead.id} />
    </div>
  );
}

function FirstResponse({ lead }: { lead: NonNullable<Awaited<ReturnType<typeof getLeadById>>> }) {
  const s = responseState(lead);
  if (s.kind === 'responded') {
    return (
      <span className={s.slow ? 'text-amber-700' : 'text-green-700'}>
        {formatDuration(s.ms)} after submission
        {lead.firstContactedAt ? ` (${centralDateTime(lead.firstContactedAt)})` : ''}
      </span>
    );
  }
  if (s.kind === 'waiting') {
    return <span className={s.slow ? 'text-red-700 font-semibold' : ''}>Waiting {formatDuration(s.ms)} — nobody has reached out yet</span>;
  }
  return <span className="text-slate-400">Not recorded (only automated follow-ups)</span>;
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[140px_1fr] gap-2 items-baseline">
      <div className="text-xs uppercase tracking-wide text-slate-500">{label}</div>
      <div className="text-slate-800">{children}</div>
    </div>
  );
}

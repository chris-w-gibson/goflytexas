// Outcome options for the "I've reached out" ack page (Jim 2026-08-31).
// Multi-select — one touch can legitimately be several of these.

export const OUTCOME_OPTIONS = [
  { id: 'phone', label: 'Made contact by phone' },
  { id: 'voicemail', label: 'Called and left a voicemail' },
  { id: 'email', label: 'Sent an email' },
  { id: 'text', label: 'Sent a text' },
  { id: 'walkin', label: 'Walk-in — met with them' },
] as const;

export type OutcomeId = (typeof OUTCOME_OPTIONS)[number]['id'];

const LABELS = new Map<string, string>(OUTCOME_OPTIONS.map((o) => [o.id, o.label]));

/**
 * One lead-sheet note line from the ack form: selected outcomes joined,
 * free-text note appended. Unknown ids are dropped (stale form / tampering).
 */
export function composeOutcomeNote(outcomes: string[], note: string): string {
  const labels = outcomes.map((o) => LABELS.get(o)).filter((l): l is string => !!l);
  const trimmed = note.trim();
  if (!labels.length && !trimmed) return 'Marked as reached out.';
  const parts: string[] = [];
  if (labels.length) parts.push(labels.join(' · '));
  if (trimmed) parts.push(trimmed);
  return parts.join(' — ');
}

/**
 * What the person is asked once they say they have reached out (Jim 2026-12-01:
 * "what's the next step / where did it leave off / what the follow up plan / are
 * they booked for something"). All optional; each answered one is a line on the
 * lead sheet under its own name, so the next person to open the lead can read
 * where it stands without the email.
 */
export const FOLLOW_THROUGH = [
  { id: 'leftOff', ask: 'Where did it leave off?', line: 'Left off', hint: 'e.g. He wants to talk to his wife first' },
  { id: 'nextStep', ask: 'What is the next step?', line: 'Next step', hint: 'e.g. Send him the block-time sheet' },
  { id: 'plan', ask: 'What is the follow-up plan?', line: 'Follow-up plan', hint: 'e.g. I call him back Tuesday afternoon' },
  { id: 'booked', ask: 'Are they booked for something?', line: 'Booked', hint: 'e.g. Discovery flight, Saturday 10 AM' },
] as const;

export type FollowThroughId = (typeof FOLLOW_THROUGH)[number]['id'];

/** The answered questions, one per line, in the order they are asked. Empty when none was answered. */
export function composeFollowThrough(answers: Partial<Record<FollowThroughId, string>>): string {
  return FOLLOW_THROUGH.map((q) => [q.line, (answers[q.id] ?? '').trim()] as const)
    .filter(([, said]) => said)
    .map(([line, said]) => `${line}: ${said}`)
    .join('\n');
}

/** The whole lead-sheet note from the page the button opens: what was done, then where it stands. */
export function composeReachedOutNote(
  outcomes: string[],
  answers: Partial<Record<FollowThroughId, string>>,
  note: string,
  /** "Thu, Dec 3, 2:00 PM" when a follow-up reminder was set with this touch. */
  reminder?: string | null,
): string {
  const done = composeOutcomeNote(outcomes, note);
  const stands = [composeFollowThrough(answers), reminder ? `Follow-up reminder: ${reminder}` : '']
    .filter(Boolean)
    .join('\n');
  if (!stands) return done;
  return done === 'Marked as reached out.' ? stands : `${done}\n${stands}`;
}

/**
 * Junk (Jim 2026-12-16, Suggestions): "When it is a junk lead such as someone selling
 * something or offering to provide a service or product lets add an option to 'What
 * happened?' to indicate it is a junk lead / telemarketing. Then maybe delete or arch the
 * lead… I also dont want to it to take the turn from the lead distribution for that person."
 * Not one of OUTCOME_OPTIONS: nobody was reached, so it stamps no response time. It
 * archives the lead and gives the turn back; with it ticked the other answers are left out.
 */
export const JUNK_OUTCOME = {
  id: 'junk',
  label: 'Junk: someone selling something or telemarketing, not a real lead',
} as const;

export function isJunk(outcomes: readonly string[]): boolean {
  return outcomes.includes(JUNK_OUTCOME.id);
}

/** The lead-sheet note for a junk mark: what was done, what became of the turn, then anything they typed. */
export function composeJunkNote(words: string, note: string): string {
  const trimmed = note.trim();
  return trimmed ? `${words} — ${trimmed}` : words;
}

/**
 * The status box on the page the lead email opens (Jim 2026-12-16, Suggestions: after
 * "I've reached out", "it would be real nice if it took them to the screen attached to be
 * able to enter the status… without having to login and go to that lead"). His picture was
 * the lead sheet's Actions box. The status names people read; the stored values do not change.
 */
export { STATUS_LABELS } from './leadFilters';

export type AckDone = { tone: 'ok' | 'bad'; text: string };

const DONE = {
  'status-new': { tone: 'ok', text: 'Saved. The status is New.' },
  'status-contacted': { tone: 'ok', text: 'Saved. The status is Contacted.' },
  'status-converted': { tone: 'ok', text: 'Saved. The status is Converted (booked).' },
  'status-gave_up': { tone: 'ok', text: 'Saved. The status is Gave up. The weekly email to them has stopped.' },
  'status-same': { tone: 'ok', text: 'That is already the status. Nothing changed.' },
  archived: { tone: 'ok', text: 'Saved. The lead is archived: off the working list and out of the follow-ups.' },
  unarchived: { tone: 'ok', text: 'Saved. The lead is back on the working list.' },
  'not-junk': { tone: 'ok', text: 'Saved. The junk mark is off and the lead is back on the working list.' },
  'junk-already': { tone: 'ok', text: 'This lead was already marked as junk. Nothing changed.' },
  'bad-status': { tone: 'bad', text: 'Not saved. That was not a status.' },
  deleted: { tone: 'ok', text: 'Deleted. The lead and its notes are gone for good.' },
  'delete-unticked': {
    tone: 'bad',
    text: 'Not deleted. Tick "Yes, delete this lead for good" first: a deleted lead cannot be brought back.',
  },
} as const satisfies Record<string, AckDone>;

export type AckDoneCode = keyof typeof DONE;

/** The line for what came back in the address (`?done=<code>`), or null for nothing or an unknown code. */
export function ackDone(v: string | string[] | undefined): AckDone | null {
  const code = Array.isArray(v) ? v[0] : v;
  return code && Object.prototype.hasOwnProperty.call(DONE, code) ? DONE[code as AckDoneCode] : null;
}

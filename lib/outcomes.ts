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

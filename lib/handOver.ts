/**
 * Handing a lead to someone on the lead sheet (Jim's call 2026-12-17, GFT-1217-05: "Should
 * we have it send an email? … this lead's just come in and was handed to you from so and
 * so. That way they have that email"). Until then a hand-over only changed the name on the
 * sheet and wrote a note. Pure: the action does the writing and the sending.
 */

export type HandOverPerson = { id: string; name: string; inRotation: boolean };

export type HandOverPlan =
  /** The lead already sits with that person (or already with nobody): nothing is written. */
  | { kind: 'same' }
  /** Taken back: nobody holds it. */
  | { kind: 'nobody' }
  /** Handed to a person. `email` says whether they are told by email, and `why` when not. */
  | { kind: 'person'; person: HandOverPerson; email: true }
  | { kind: 'person'; person: HandOverPerson; email: false; why: 'self' | 'not-on-call' };

/**
 * Who is told. The person the lead is handed to gets the lead email, with two exceptions:
 * someone who hands a lead to themselves (they are looking at it), and someone who is not on
 * the On call list. That list is the one switch for "this person gets lead email" (Jim
 * 11/26: a person who should not get lead email is taken out of the rotation), and the
 * hand-over list offers every user, on the list or not.
 */
export function handOverPlan(i: {
  currentOwnerId: string | null;
  next: HandOverPerson | null;
  byUserId: string | null;
}): HandOverPlan {
  if ((i.next?.id ?? null) === i.currentOwnerId) return { kind: 'same' };
  if (!i.next) return { kind: 'nobody' };
  if (i.next.id === i.byUserId) return { kind: 'person', person: i.next, email: false, why: 'self' };
  if (!i.next.inRotation) return { kind: 'person', person: i.next, email: false, why: 'not-on-call' };
  return { kind: 'person', person: i.next, email: true };
}

/** What comes back in the address after a hand-over (`?handed=<code>`). */
export const HAND_OVER_CODES = ['emailed', 'self', 'not-on-call', 'email-failed', 'nobody', 'same'] as const;
export type HandOverCode = (typeof HAND_OVER_CODES)[number];

export function handOverCode(plan: HandOverPlan, emailSent: boolean): HandOverCode {
  if (plan.kind !== 'person') return plan.kind;
  if (!plan.email) return plan.why;
  return emailSent ? 'emailed' : 'email-failed';
}

/** The line the lead sheet prints. `holder` is who holds the lead now, null for nobody. */
export function handOverWords(
  v: string | string[] | undefined,
  holder: string | null,
): { tone: 'ok' | 'bad'; text: string } | null {
  const code = (Array.isArray(v) ? v[0] : v) as HandOverCode | undefined;
  if (!code || !(HAND_OVER_CODES as readonly string[]).includes(code)) return null;
  const who = holder ?? 'that person';
  switch (code) {
    case 'emailed':
      return { tone: 'ok', text: `Handed to ${who}. They were emailed this lead and told who handed it over.` };
    case 'self':
      return { tone: 'ok', text: 'Saved. The lead is yours now. No email was sent, since you are looking at it.' };
    case 'not-on-call':
      return {
        tone: 'ok',
        text: `Handed to ${who}. No email was sent: ${who} is not on the On call list, and lead email only goes to people on it.`,
      };
    case 'email-failed':
      return { tone: 'bad', text: `Handed to ${who}, but the email to them did not go. Tell them yourself.` };
    case 'nobody':
      return { tone: 'ok', text: 'Saved. Nobody holds this lead now; the shared inbox has it.' };
    case 'same':
      return { tone: 'ok', text: holder ? `${holder} already holds this lead. Nothing changed.` : 'Nobody holds this lead already. Nothing changed.' };
  }
}

/**
 * Who a typed-in lead goes to (Jim 2026-12-16, Suggestions, with a picture of "+ Add
 * lead": "we should be able to assign it to a member on the On Call list"). Until then a
 * typed lead always belonged to whoever typed it. Pure: the form and its action read it.
 */

export type GiveToPerson = { id: string; name: string; email: string };

export type GiveToChoice =
  /** Nothing picked, or they picked themselves: the lead is the typist's, as before. */
  | { kind: 'me' }
  /** Somebody else on the On call list: the lead is theirs and they get the lead email. */
  | { kind: 'person'; person: GiveToPerson }
  /** An id that is not on the On call list (a stale page, a tampered form): refused. */
  | { kind: 'unknown' };

export function giveToChoice(picked: string, onCall: readonly GiveToPerson[], typistId: string | null): GiveToChoice {
  const id = picked.trim();
  if (!id || id === typistId) return { kind: 'me' };
  const person = onCall.find((p) => p.id === id);
  return person ? { kind: 'person', person: { id: person.id, name: person.name, email: person.email } } : { kind: 'unknown' };
}

/** The choices the form lists: the typist first, then everyone else on the On call list in its order. */
export function giveToOptions(
  onCall: readonly (GiveToPerson & { order: number })[],
  typist: { id: string; name: string } | null,
): { value: string; label: string }[] {
  const first = typist
    ? { value: '', label: `Me (${typist.name || 'whoever is signed in'})` }
    : { value: '', label: 'Nobody: the shared inbox has it' };
  const others = [...onCall]
    .sort((a, b) => a.order - b.order)
    .filter((p) => p.id !== typist?.id)
    .map((p) => ({ value: p.id, label: p.name }));
  return [first, ...others];
}

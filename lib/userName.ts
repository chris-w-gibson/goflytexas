/**
 * Changing a person's name on the Users page (Jim's call 2026-12-17, GFT-1217-16: one
 * instructor was listed by first name only and "I can't edit them"). Pure: the action
 * does the writing.
 */

export const NAME_MAX = 120;

export type NameCheck = { ok: true; name: string } | { ok: false; error: string };

/** A name as it will be stored: trimmed, single spaces. Empty or over the limit is refused. */
export function checkName(typed: unknown): NameCheck {
  const name = (typeof typed === 'string' ? typed : '').replace(/\s+/g, ' ').trim();
  if (!name) return { ok: false, error: 'A name is needed.' };
  if (name.length > NAME_MAX) return { ok: false, error: `That name is too long (${NAME_MAX} characters at most).` };
  return { ok: true, name };
}

export const RENAME_OUTCOMES = ['saved', 'same', 'empty', 'long'] as const;
export type RenameOutcome = (typeof RENAME_OUTCOMES)[number];

export function parseRenameOutcome(v: string | string[] | undefined): RenameOutcome | null {
  const s = Array.isArray(v) ? v[0] : v;
  return (RENAME_OUTCOMES as readonly string[]).includes(s ?? '') ? (s as RenameOutcome) : null;
}

/** The line under the person's row after Save name. */
export function renameNotice(outcome: RenameOutcome, name: string): { tone: 'ok' | 'bad'; text: string } {
  switch (outcome) {
    case 'saved':
      return {
        tone: 'ok',
        text: `Saved. The name is ${name} on the On call list and on every lead that went to them. Notes already written keep the name they were written under.`,
      };
    case 'same':
      return { tone: 'ok', text: 'That is already the name. Nothing changed.' };
    case 'empty':
      return { tone: 'bad', text: 'Not saved. A name is needed.' };
    case 'long':
      return { tone: 'bad', text: `Not saved. That name is too long (${NAME_MAX} characters at most).` };
  }
}

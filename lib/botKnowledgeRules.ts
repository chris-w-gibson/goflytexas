/**
 * Bot Knowledge, the parts with no database in them: what a typed note may be, and the
 * text both assistants (website chat and phone) are handed.
 *
 * Jim 2026-12-16: "need a way to update GFT bot by just typing in the box". Until then the
 * page took files only, and nobody could read or change what was in one.
 */

/** A typed note is a fact or two, not a handbook: a long one belongs in a document. */
export const NOTE_MAX = 4000;
export const TITLE_MAX = 200;
/** Max text kept per document (~50 KB); the same bound an upload has. */
export const MAX_EXTRACTED_BYTES = 50 * 1024;

export type KnowledgeSource = 'upload' | 'typed';

export function isTyped(source: string | null | undefined): boolean {
  return source === 'typed';
}

const tidy = (v: unknown): string =>
  (typeof v === 'string' ? v : '').replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

export type Checked = { ok: true; title: string; content: string } | { ok: false; error: string };

/** The name a note goes by when none was typed: its first line, cut at a word. */
export function noteTitle(title: unknown, content: string): string {
  const typed = tidy(title).replace(/\s+/g, ' ');
  if (typed) return typed.slice(0, TITLE_MAX);
  const first = content.split('\n')[0].replace(/\s+/g, ' ').trim();
  if (first.length <= 60) return first;
  const cut = first.slice(0, 60);
  const atWord = cut.lastIndexOf(' ');
  return `${(atWord > 30 ? cut.slice(0, atWord) : cut).replace(/[\s.,;:]+$/, '')}…`;
}

/** A note typed into the box. The short name is optional. */
export function checkNote(title: unknown, content: unknown): Checked {
  const text = tidy(content);
  if (!text) return { ok: false, error: 'Type what the assistant should know.' };
  if (text.length > NOTE_MAX) {
    return { ok: false, error: `That is over ${NOTE_MAX} characters. Shorten it, or upload it as a document.` };
  }
  return { ok: true, title: noteTitle(title, text), content: text };
}

/** A document or note after someone opened it and changed it. */
export function checkEdit(title: unknown, content: unknown): Checked {
  const name = tidy(title).replace(/\s+/g, ' ');
  const text = tidy(content);
  if (!name) return { ok: false, error: 'Give it a name.' };
  if (name.length > TITLE_MAX) return { ok: false, error: `The name is over ${TITLE_MAX} characters.` };
  if (!text) return { ok: false, error: 'There is no text left. To take it away from the assistant, use Deactivate or Delete.' };
  if (Buffer.byteLength(text, 'utf-8') > MAX_EXTRACTED_BYTES) {
    return { ok: false, error: `That is over ${Math.round(MAX_EXTRACTED_BYTES / 1024)} KB of text. Split it into two.` };
  }
  return { ok: true, title: name, content: text };
}

export type Knowledge = {
  id: string;
  title: string;
  content: string;
  source?: string | null;
  createdAt?: Date | null;
  updatedAt?: Date | null;
};

const when = (k: Knowledge): number => (k.updatedAt ?? k.createdAt ?? new Date(0)).getTime();

/**
 * The order the assistants read them in: uploaded documents by id (as before: a stable order
 * keeps the prompt cache), then typed notes, oldest first, so the latest word comes last.
 */
export function orderKnowledge<T extends Knowledge>(docs: readonly T[]): T[] {
  const byId = (a: T, b: T) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  return [
    ...docs.filter((d) => !isTyped(d.source)).sort(byId),
    ...docs.filter((d) => isTyped(d.source)).sort((a, b) => when(a) - when(b) || byId(a, b)),
  ];
}

export const NO_KNOWLEDGE_FALLBACK =
  'No reference documents have been uploaded yet. Say you cannot answer detailed questions right now and offer the contact options.';

/** Said once, above the typed notes: a note is the school correcting or adding to its documents. */
export const NOTES_LEAD =
  'Notes typed by the flight school staff. They are part of the reference documents. Where a note and a document disagree, the note is right. Where two notes disagree, the later one is right.';

const day = (d: Date): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

/** A title inside the quotes of a tag. */
const attr = (s: string): string => s.replace(/"/g, "'");

/**
 * Pure: the exact text both the chat and voice brains are handed. With no typed notes it is
 * what it always was, `<document title="…">` blocks and nothing else.
 */
export function formatKnowledgeText(docs: readonly Omit<Knowledge, 'id'>[]): string {
  if (docs.length === 0) return NO_KNOWLEDGE_FALLBACK;
  const documents = docs.filter((d) => !isTyped(d.source));
  const notes = docs.filter((d) => isTyped(d.source));
  const parts = documents.map((doc) => `<document title="${attr(doc.title)}">\n${doc.content}\n</document>`);
  if (notes.length) {
    parts.push(
      [
        NOTES_LEAD,
        ...notes.map((n) => {
          const at = n.updatedAt ?? n.createdAt;
          return `<note title="${attr(n.title)}"${at ? ` written="${day(at)}"` : ''}>\n${n.content}\n</note>`;
        }),
      ].join('\n\n'),
    );
  }
  return parts.join('\n\n');
}

/** "Typed note · Jim Malone · Dec 17" / "rates.pdf · 3.1 KB · Dec 1", then who changed it since. */
export function changedLine(byName: string | null | undefined, onDay: string | null): string | null {
  if (!onDay) return null;
  return byName ? `Changed by ${byName} · ${onDay}` : `Changed ${onDay}`;
}

import { describe, expect, it } from 'vitest';
import {
  changedLine,
  checkEdit,
  checkNote,
  formatKnowledgeText,
  MAX_EXTRACTED_BYTES,
  NO_KNOWLEDGE_FALLBACK,
  NOTE_MAX,
  NOTES_LEAD,
  noteTitle,
  orderKnowledge,
} from '../botKnowledgeRules';

describe('a note typed into the box', () => {
  it('needs words', () => {
    expect(checkNote('', '   \n ')).toEqual({ ok: false, error: 'Type what the assistant should know.' });
    expect(checkNote(null, null)).toMatchObject({ ok: false });
  });

  it('is refused past the limit, in plain words', () => {
    const r = checkNote('', 'a'.repeat(NOTE_MAX + 1));
    expect(r).toEqual({ ok: false, error: `That is over ${NOTE_MAX} characters. Shorten it, or upload it as a document.` });
    expect(checkNote('', 'a'.repeat(NOTE_MAX))).toMatchObject({ ok: true });
  });

  it('is tidied and takes the name that was typed', () => {
    expect(checkNote('  Holiday   hours ', ' We are closed Dec 24.\r\n\r\n\r\n\r\nBack on the 26th. ')).toEqual({
      ok: true,
      title: 'Holiday hours',
      content: 'We are closed Dec 24.\n\nBack on the 26th.',
    });
  });

  it('is named after its first line when no name was typed, cut at a word', () => {
    expect(noteTitle('', 'We are closed December 24 and 25.\nMore.')).toBe('We are closed December 24 and 25.');
    const long = 'The round gauge planes rent for one hundred and seventy dollars an hour starting in January';
    const t = noteTitle('', long);
    expect(t.endsWith('…')).toBe(true);
    expect(t.length).toBeLessThanOrEqual(61);
    expect(long.startsWith(t.slice(0, -1))).toBe(true);
    expect(t.slice(0, -1).endsWith(' ')).toBe(false);
  });
});

describe('a document opened and changed', () => {
  it('needs a name and some text', () => {
    expect(checkEdit(' ', 'text')).toEqual({ ok: false, error: 'Give it a name.' });
    expect(checkEdit('Rates', '  ')).toMatchObject({ ok: false });
    expect(checkEdit('Rates', ' $180 an hour ')).toEqual({ ok: true, title: 'Rates', content: '$180 an hour' });
  });

  it('keeps the bound an upload has', () => {
    expect(checkEdit('Big', 'a'.repeat(MAX_EXTRACTED_BYTES + 1))).toMatchObject({ ok: false });
    expect(checkEdit('Big', 'a'.repeat(MAX_EXTRACTED_BYTES))).toMatchObject({ ok: true });
  });
});

describe('what the assistants are handed', () => {
  const rates = { id: 'b', title: 'Rates', content: 'Round gauge: $180 an hour.', source: 'upload' };
  const club = { id: 'a', title: 'Club', content: 'Dues are monthly.', source: 'upload' };

  it('is what it always was when there are no typed notes', () => {
    expect(formatKnowledgeText([])).toBe(NO_KNOWLEDGE_FALLBACK);
    expect(formatKnowledgeText(orderKnowledge([rates, club]))).toBe(
      '<document title="Club">\nDues are monthly.\n</document>\n\n<document title="Rates">\nRound gauge: $180 an hour.\n</document>',
    );
    // A row from before the change has no source at all.
    expect(formatKnowledgeText([{ title: 'Club', content: 'Dues are monthly.' }])).toBe(
      '<document title="Club">\nDues are monthly.\n</document>',
    );
  });

  it('puts typed notes after the documents, oldest first, under one line that says a note wins', () => {
    const older = { id: 'z', title: 'Closed', content: 'Closed Dec 24.', source: 'typed', createdAt: new Date('2026-12-17T15:00:00Z') };
    const newer = {
      id: 'c',
      title: 'Round gauge',
      content: 'Round gauge is $170 an hour.',
      source: 'typed',
      createdAt: new Date('2026-12-01T15:00:00Z'),
      updatedAt: new Date('2026-12-18T02:00:00Z'), // Dec 17, 8 PM Central
    };
    const ordered = orderKnowledge([newer, rates, older, club]);
    expect(ordered.map((d) => d.id)).toEqual(['a', 'b', 'z', 'c']);
    expect(formatKnowledgeText(ordered)).toBe(
      [
        '<document title="Club">\nDues are monthly.\n</document>',
        '<document title="Rates">\nRound gauge: $180 an hour.\n</document>',
        `${NOTES_LEAD}\n\n<note title="Closed" written="2026-12-17">\nClosed Dec 24.\n</note>\n\n<note title="Round gauge" written="2026-12-17">\nRound gauge is $170 an hour.\n</note>`,
      ].join('\n\n'),
    );
    expect(NOTES_LEAD).toContain('the note is right');
  });

  it('gives the same order every time (a shuffled list breaks the prompt cache)', () => {
    const n1 = { id: 'n1', title: 'A', content: 'a', source: 'typed', createdAt: new Date('2026-12-17T15:00:00Z') };
    const n2 = { id: 'n2', title: 'B', content: 'b', source: 'typed', createdAt: new Date('2026-12-17T15:00:00Z') };
    const one = orderKnowledge([n2, rates, n1, club]).map((d) => d.id);
    const two = orderKnowledge([club, n1, n2, rates]).map((d) => d.id);
    expect(one).toEqual(['a', 'b', 'n1', 'n2']);
    expect(two).toEqual(one);
  });

  it('works with only notes, and a quote in a name does not break the tag', () => {
    const text = formatKnowledgeText([{ title: 'The "big" hangar', content: 'It is hangar 4.', source: 'typed' }]);
    expect(text).toBe(`${NOTES_LEAD}\n\n<note title="The 'big' hangar">\nIt is hangar 4.\n</note>`);
  });
});

describe('the line that says who changed it', () => {
  it('names the person when there is one', () => {
    expect(changedLine('Jim Malone', 'Dec 17')).toBe('Changed by Jim Malone · Dec 17');
    expect(changedLine(null, 'Dec 17')).toBe('Changed Dec 17');
    expect(changedLine('Jim Malone', null)).toBeNull();
  });
});

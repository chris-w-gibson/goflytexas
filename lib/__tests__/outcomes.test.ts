import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import {
  JUNK_OUTCOME,
  OUTCOME_OPTIONS,
  STATUS_LABELS,
  ackDone,
  composeFollowThrough,
  composeJunkNote,
  composeOutcomeNote,
  composeReachedOutNote,
  isJunk,
} from '../outcomes';
import { PIPELINE_STATUSES } from '../leadFilters';

describe('composeOutcomeNote', () => {
  it('joins selected outcomes with the free-text note', () => {
    expect(composeOutcomeNote(['phone', 'text'], 'wants Saturday am')).toBe(
      'Made contact by phone · Sent a text — wants Saturday am',
    );
  });

  it('works with outcomes only', () => {
    expect(composeOutcomeNote(['voicemail'], '  ')).toBe('Called and left a voicemail');
  });

  it('works with a note only', () => {
    expect(composeOutcomeNote([], 'spoke at the airport')).toBe('spoke at the airport');
  });

  it('falls back to a plain ack when nothing was entered', () => {
    expect(composeOutcomeNote([], '')).toBe('Marked as reached out.');
  });

  it('drops unknown outcome ids', () => {
    expect(composeOutcomeNote(['phone', 'bogus'], '')).toBe('Made contact by phone');
  });
});

// Jim 2026-12-01: reaching out "should trigger notes… what's the next step /
// where did it leave off / what the follow up plan / are they booked".
describe('composeReachedOutNote', () => {
  const answers = { nextStep: ' Send the block sheet ', leftOff: 'Wants to ask his wife', booked: '', plan: 'Call Tuesday' };

  it('puts each answered question on its own line, in the order asked, and skips the blank one', () => {
    expect(composeFollowThrough(answers)).toBe(
      'Left off: Wants to ask his wife\nNext step: Send the block sheet\nFollow-up plan: Call Tuesday',
    );
  });

  it('leads with what was done, then where it stands', () => {
    expect(composeReachedOutNote(['phone'], { booked: 'Discovery flight Saturday 10 AM' }, 'nice guy')).toBe(
      'Made contact by phone — nice guy\nBooked: Discovery flight Saturday 10 AM',
    );
  });

  it('is only the answers when nothing else was entered, and the plain line when nothing at all was', () => {
    expect(composeReachedOutNote([], { nextStep: 'Email the rates' }, '')).toBe('Next step: Email the rates');
    expect(composeReachedOutNote([], {}, ' ')).toBe('Marked as reached out.');
  });
});

// Jim 2026-12-02: a follow-up reminder set with the touch is written on the lead too.
describe('a reminder on the reached-out note', () => {
  it('is the last line, after where it stands', () => {
    expect(composeReachedOutNote(['voicemail'], { plan: 'Call Thursday' }, '', 'Thu, Dec 3, 2:00 PM')).toBe(
      'Called and left a voicemail\nFollow-up plan: Call Thursday\nFollow-up reminder: Thu, Dec 3, 2:00 PM',
    );
  });

  it('stands alone when nothing else was entered, and adds nothing when none was set', () => {
    expect(composeReachedOutNote([], {}, '', 'Thu, Dec 3, 2:00 PM')).toBe('Follow-up reminder: Thu, Dec 3, 2:00 PM');
    expect(composeReachedOutNote(['phone'], {}, '', null)).toBe('Made contact by phone');
  });
});


// Jim 2026-12-16 (Suggestions): a junk answer under "What happened?", and the status box
// on the page the lead email opens.
describe('a junk lead', () => {
  it('is its own answer, not one of the ways a person was reached', () => {
    expect(OUTCOME_OPTIONS.map((o): string => o.id)).not.toContain(JUNK_OUTCOME.id);
    expect(isJunk(['phone', 'junk'])).toBe(true);
    expect(isJunk(['phone'])).toBe(false);
    // A stale or tampered form cannot write "junk" into an ordinary note.
    expect(composeOutcomeNote(['junk'], '')).toBe('Marked as reached out.');
  });

  it('writes what was done and anything they typed', () => {
    expect(composeJunkNote('Marked as junk and archived.', ' selling web design ')).toBe(
      'Marked as junk and archived. — selling web design',
    );
    expect(composeJunkNote('Marked as junk and archived.', '')).toBe('Marked as junk and archived.');
  });
});

describe('the status box on the reached-out page', () => {
  it('names every pipeline status', () => {
    expect(Object.keys(STATUS_LABELS).sort()).toEqual([...PIPELINE_STATUSES].sort());
    expect(STATUS_LABELS.converted).toBe('Converted (booked)');
  });

  it('says what each button did, and nothing for a code it does not know', () => {
    for (const s of PIPELINE_STATUSES) expect(ackDone(`status-${s}`)?.text).toContain(STATUS_LABELS[s]);
    expect(ackDone('archived')?.tone).toBe('ok');
    expect(ackDone('bad-status')?.tone).toBe('bad');
    expect(ackDone('toString')).toBeNull();
    expect(ackDone(undefined)).toBeNull();
  });

  it('says a lead was deleted, and says why one was not', () => {
    expect(ackDone('deleted')).toEqual({ tone: 'ok', text: 'Deleted. The lead and its notes are gone for good.' });
    expect(ackDone('delete-unticked')?.tone).toBe('bad');
    expect(ackDone('delete-unticked')?.text).toContain('cannot be brought back');
  });

  it('deletes only after the tick has been checked, and finds the lead by its own token', () => {
    const page = readFileSync(join(__dirname, '../../app/ack/page.tsx'), 'utf-8');
    const action = page.slice(page.indexOf('async function deleteAction'), page.indexOf('function DeleteForm'));
    const tick = action.indexOf("formData.get('confirm') !== 'on'");
    expect(tick).toBeGreaterThan(-1);
    expect(action.indexOf('await deleteLead(')).toBeGreaterThan(tick);
    expect(action).toContain('getLeadByContactToken(token)');
    expect(action).not.toContain("formData.get('id')");
  });
});

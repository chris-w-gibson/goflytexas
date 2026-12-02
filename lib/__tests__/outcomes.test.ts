import { describe, expect, it } from 'vitest';
import { composeFollowThrough, composeOutcomeNote, composeReachedOutNote } from '../outcomes';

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


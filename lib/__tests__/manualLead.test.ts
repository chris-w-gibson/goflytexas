import { describe, expect, it } from 'vitest';
import { giveToChoice, giveToOptions } from '../manualLead';

// Jim 2026-12-16 (Suggestions, with a picture of "+ Add lead"): "we should be able to
// assign it to a member on the On Call list".
const kristin = { id: 'kristin', name: 'Kristin Mader', email: 'k@example.com', order: 13 };
const trent = { id: 'trent', name: 'Trent Wilcox', email: 't@example.com', order: 14 };
const logan = { id: 'logan', name: 'Logan Daniels', email: 'l@example.com', order: 10 };
const onCall = [kristin, trent, logan];

describe('who a typed-in lead goes to', () => {
  it('stays with whoever typed it when nothing is picked, or they pick themselves', () => {
    expect(giveToChoice('', onCall, 'jim')).toEqual({ kind: 'me' });
    expect(giveToChoice('trent', onCall, 'trent')).toEqual({ kind: 'me' });
  });

  it('goes to the person picked from the On call list', () => {
    expect(giveToChoice('trent', onCall, 'jim')).toEqual({
      kind: 'person',
      person: { id: 'trent', name: 'Trent Wilcox', email: 't@example.com' },
    });
  });

  it('refuses someone who is not on the On call list', () => {
    expect(giveToChoice('stranger', onCall, 'jim')).toEqual({ kind: 'unknown' });
  });

  it('lists the typist first, then the On call list in its order without them', () => {
    expect(giveToOptions(onCall, { id: 'trent', name: 'Trent Wilcox' })).toEqual([
      { value: '', label: 'Me (Trent Wilcox)' },
      { value: 'logan', label: 'Logan Daniels' },
      { value: 'kristin', label: 'Kristin Mader' },
    ]);
  });

  it('with nobody signed in by name, offers the shared inbox first', () => {
    expect(giveToOptions([kristin], null)[0]).toEqual({ value: '', label: 'Nobody: the shared inbox has it' });
  });
});

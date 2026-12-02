import { describe, expect, it } from 'vitest';
import {
  centralInstant,
  centralWall,
  followUpAfterTouch,
  followUpState,
  pickedInstant,
  pickedValue,
  remindChoices,
  remindPlan,
  remindWords,
  reminderIsDue,
} from '../followUpReminder';

// Jim 2026-12-02: "a follow up tool if the customer says something like: can you
// call me back tomorrow afternoon, next week, next month, etc. If we can make it
// just like the iPhone follow up that would be really cool."

// Wednesday 12/2/2026, 1:48 PM Central (winter: UTC-6).
const NOW = new Date('2026-12-02T19:48:00Z');
const at = (iso: string) => new Date(iso);

describe('Central wall-clock times', () => {
  it('reads an instant as the clock in Texas shows it, winter and summer', () => {
    expect(centralWall(NOW)).toEqual({ y: 2026, m: 12, d: 2, hh: 13, mm: 48 });
    expect(centralWall(at('2026-07-04T02:30:00Z'))).toEqual({ y: 2026, m: 7, d: 3, hh: 21, mm: 30 });
  });

  it('turns a Texas clock time back into the instant, on either side of a clock change', () => {
    expect(centralInstant({ y: 2026, m: 12, d: 3, hh: 14, mm: 0 }).toISOString()).toBe('2026-12-03T20:00:00.000Z');
    expect(centralInstant({ y: 2026, m: 7, d: 3, hh: 9, mm: 0 }).toISOString()).toBe('2026-07-03T14:00:00.000Z');
    // Clocks go forward on 3/8/2026: 9 AM the day before is UTC-6, the day after UTC-5.
    expect(centralInstant({ y: 2026, m: 3, d: 7, hh: 9, mm: 0 }).toISOString()).toBe('2026-03-07T15:00:00.000Z');
    expect(centralInstant({ y: 2026, m: 3, d: 9, hh: 9, mm: 0 }).toISOString()).toBe('2026-03-09T14:00:00.000Z');
    // And back on 11/1/2026.
    expect(centralInstant({ y: 2026, m: 11, d: 2, hh: 9, mm: 0 }).toISOString()).toBe('2026-11-02T15:00:00.000Z');
  });

  it('prints a reminder time the way a person says it', () => {
    expect(remindWords(at('2026-12-03T20:00:00Z'))).toBe('Thu, Dec 3, 2:00 PM');
  });
});

describe('the ready-made times', () => {
  it('are later today, tomorrow morning and afternoon, next week and next month, in Central', () => {
    expect(remindChoices(NOW).map((c) => [c.id, c.label, remindWords(c.at)])).toEqual([
      ['later', 'Later today', 'Wed, Dec 2, 4:48 PM'],
      ['tomorrow_am', 'Tomorrow morning', 'Thu, Dec 3, 9:00 AM'],
      ['tomorrow_pm', 'Tomorrow afternoon', 'Thu, Dec 3, 2:00 PM'],
      ['next_week', 'Next week', 'Wed, Dec 9, 9:00 AM'],
      ['next_month', 'Next month', 'Sat, Jan 2, 9:00 AM'],
    ]);
  });

  it('do not offer later today once it would land in the evening', () => {
    // 4:59 PM Central still lands at 7:59 PM; 5:00 PM would land at 8.
    expect(remindChoices(at('2026-12-02T22:59:00Z'))[0].id).toBe('later');
    expect(remindChoices(at('2026-12-02T23:00:00Z')).map((c) => c.id)).toEqual(['tomorrow_am', 'tomorrow_pm', 'next_week', 'next_month']);
  });

  it('mean tomorrow in Texas, not tomorrow in UTC, late in the evening', () => {
    // 9:30 PM Central on 12/2 is already 12/3 in UTC.
    const late = at('2026-12-03T03:30:00Z');
    expect(remindWords(remindChoices(late).find((c) => c.id === 'tomorrow_am')!.at)).toBe('Thu, Dec 3, 9:00 AM');
  });

  it('keep the hour across a clock change, and end a short month on its last day', () => {
    // Friday 3/6/2026: next week is past the spring change, still 9 AM.
    const beforeChange = at('2026-03-06T18:00:00Z');
    expect(remindWords(remindChoices(beforeChange).find((c) => c.id === 'next_week')!.at)).toBe('Fri, Mar 13, 9:00 AM');
    // 1/31: next month has no 31st.
    const jan31 = at('2027-01-31T18:00:00Z');
    expect(remindWords(remindChoices(jan31).find((c) => c.id === 'next_month')!.at)).toBe('Sun, Feb 28, 9:00 AM');
  });
});

describe('a picked day and time', () => {
  it('is read as Central and shown back the same', () => {
    expect(pickedInstant('2026-12-04T14:30')?.toISOString()).toBe('2026-12-04T20:30:00.000Z');
    expect(pickedValue(at('2026-12-04T20:30:00Z'))).toBe('2026-12-04T14:30');
  });

  it('is nothing when it is not a day and time', () => {
    expect([pickedInstant(''), pickedInstant('tomorrow'), pickedInstant('2026-13-01T10:00'), pickedInstant('2026-02-30T10:00')]).toEqual([
      null,
      null,
      null,
      null,
    ]);
  });
});

describe('what the form asked for', () => {
  it('sets a ready-made time', () => {
    expect(remindPlan('tomorrow_pm', '', NOW)).toEqual({ kind: 'set', at: at('2026-12-03T20:00:00Z') });
  });

  it('sets a picked time, also when only the box was filled', () => {
    const want = { kind: 'set', at: at('2026-12-04T20:30:00Z') };
    expect(remindPlan('pick', '2026-12-04T14:30', NOW)).toEqual(want);
    expect(remindPlan('none', '2026-12-04T14:30', NOW)).toEqual(want);
  });

  it('lets a ready-made time win over a box that was also filled', () => {
    expect(remindPlan('next_week', '2026-12-04T14:30', NOW)).toEqual({ kind: 'set', at: at('2026-12-09T15:00:00Z') });
  });

  it('sets nothing for a time that has passed, is years out, or is not a time', () => {
    expect([
      remindPlan('pick', '2026-12-02T13:00', NOW),
      remindPlan('pick', '2029-01-01T09:00', NOW),
      remindPlan('pick', '', NOW),
      remindPlan('pick', 'soon', NOW),
    ]).toEqual([{ kind: 'bad' }, { kind: 'bad' }, { kind: 'bad' }, { kind: 'bad' }]);
  });

  it('leaves things alone when nothing was asked, and clears on request', () => {
    expect([remindPlan('none', '', NOW), remindPlan('', '', NOW), remindPlan('bogus', '', NOW)]).toEqual([
      { kind: 'keep' },
      { kind: 'keep' },
      { kind: 'keep' },
    ]);
    expect(remindPlan('clear', '2026-12-04T14:30', NOW)).toEqual({ kind: 'clear' });
  });

  it('does not take later today when it is no longer offered', () => {
    expect(remindPlan('later', '', at('2026-12-02T23:30:00Z'))).toEqual({ kind: 'keep' });
  });
});

describe('what is stored once a touch is logged', () => {
  const ahead = at('2026-12-03T20:00:00Z');
  const past = at('2026-12-02T15:00:00Z');

  it('stores a new time, over whatever was there', () => {
    expect(followUpAfterTouch(past, { kind: 'set', at: ahead }, NOW)).toEqual({ change: true, at: ahead });
    expect(followUpAfterTouch(null, { kind: 'set', at: ahead }, NOW)).toEqual({ change: true, at: ahead });
  });

  it('keeps a reminder that is still ahead when nothing was asked', () => {
    expect(followUpAfterTouch(ahead, { kind: 'keep' }, NOW)).toEqual({ change: false });
    expect(followUpAfterTouch(null, { kind: 'keep' }, NOW)).toEqual({ change: false });
  });

  it('clears one whose time has come: the touch is the follow-up', () => {
    expect(followUpAfterTouch(past, { kind: 'keep' }, NOW)).toEqual({ change: true, at: null });
    expect(followUpAfterTouch(past, { kind: 'bad' }, NOW)).toEqual({ change: true, at: null });
  });

  it('clears on request, and has nothing to do when none was set', () => {
    expect(followUpAfterTouch(ahead, { kind: 'clear' }, NOW)).toEqual({ change: true, at: null });
    expect(followUpAfterTouch(null, { kind: 'clear' }, NOW)).toEqual({ change: false });
  });
});

describe('on the leads list and the lead sheet', () => {
  it('is nothing, coming up, or due', () => {
    expect(followUpState(null, NOW)).toEqual({ kind: 'none' });
    expect(followUpState('2026-12-03T20:00:00Z', NOW)).toEqual({ kind: 'ahead', words: 'Thu, Dec 3, 2:00 PM' });
    expect(followUpState(at('2026-12-02T15:00:00Z'), NOW)).toEqual({ kind: 'due', words: 'Wed, Dec 2, 9:00 AM' });
  });
});

describe('when the reminder email goes', () => {
  it('goes on the hourly run before its time, never a run early', () => {
    const two = at('2026-12-03T20:00:00Z'); // 2:00 PM
    expect(reminderIsDue(two, at('2026-12-03T18:17:00Z'))).toBe(false); // 12:17 PM run
    expect(reminderIsDue(two, at('2026-12-03T19:17:00Z'))).toBe(true); // 1:17 PM run
    const twoTwenty = at('2026-12-03T20:20:00Z');
    expect(reminderIsDue(twoTwenty, at('2026-12-03T19:17:00Z'))).toBe(false);
    expect(reminderIsDue(twoTwenty, at('2026-12-03T20:17:00Z'))).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import {
  centralInstant,
  centralWall,
  followUpAfterTouch,
  followUpState,
  pickedInstant,
  pickedValue,
  remindDone,
  remindDoneWords,
  remindNote,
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

// Jim, the same evening: "why don't we just make it one option and they pick the
// date and time… remind me on this day at this time". One box, no ready-made times.
describe('what the form asked for', () => {
  it('sets the day and time picked in the box, read as Central', () => {
    expect(remindPlan('2026-12-04T14:30', false, NOW)).toEqual({ kind: 'set', at: at('2026-12-04T20:30:00Z') });
  });

  it('means that clock time in Texas late in the evening, when UTC is already tomorrow', () => {
    // 9:30 PM Central on 12/2 is 12/3 in UTC; "12/3 at 9 AM" is still tomorrow morning in Texas.
    const late = at('2026-12-03T03:30:00Z');
    const plan = remindPlan('2026-12-03T09:00', false, late);
    expect(plan.kind === 'set' && remindWords(plan.at)).toBe('Thu, Dec 3, 9:00 AM');
  });

  it('keeps the hour picked on the far side of a clock change', () => {
    // Friday 3/6/2026, picked for the Friday after the spring change.
    const plan = remindPlan('2026-03-13T09:00', false, at('2026-03-06T18:00:00Z'));
    expect(plan.kind === 'set' && remindWords(plan.at)).toBe('Fri, Mar 13, 9:00 AM');
  });

  it('sets nothing for a time that has passed, is years out, or is not a time', () => {
    expect([
      remindPlan('2026-12-02T13:00', false, NOW),
      remindPlan('2029-01-01T09:00', false, NOW),
      remindPlan('soon', false, NOW),
      remindPlan('tomorrow_pm', false, NOW),
    ]).toEqual([{ kind: 'bad' }, { kind: 'bad' }, { kind: 'bad' }, { kind: 'bad' }]);
  });

  it('leaves things alone when the box is empty', () => {
    expect([remindPlan('', false, NOW), remindPlan('   ', false, NOW), remindPlan(null, false, NOW), remindPlan(undefined, false, NOW)]).toEqual([
      { kind: 'keep' },
      { kind: 'keep' },
      { kind: 'keep' },
      { kind: 'keep' },
    ]);
  });

  it('clears on the tick, and a time in the box wins over the tick', () => {
    expect(remindPlan('', true, NOW)).toEqual({ kind: 'clear' });
    expect(remindPlan('2026-12-04T14:30', true, NOW)).toEqual({ kind: 'set', at: at('2026-12-04T20:30:00Z') });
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

// Trent 2026-12-16 (Suggestions): "Can we add in a reminder for a follow up in this screen",
// with a picture of the lead sheet.
describe('the reminder box on the lead sheet', () => {
  const now = new Date('2026-12-17T18:00:00Z'); // noon Central
  const at = new Date('2026-12-18T20:00:00Z'); // Fri Dec 18, 2:00 PM Central

  it('sets one where there was none, and moves one that was set', () => {
    const plan = remindPlan('2026-12-18T14:00', false, now);
    expect(plan).toEqual({ kind: 'set', at });
    expect(remindDone(plan, null)).toBe('set');
    expect(remindDone(plan, new Date('2026-12-20T20:00:00Z'))).toBe('moved');
    expect(remindNote('set', at)).toBe('Follow-up reminder: Fri, Dec 18, 2:00 PM');
    expect(remindNote('moved', at)).toBe('Follow-up reminder: Fri, Dec 18, 2:00 PM');
  });

  it('clears one that is set, and says nothing happened when none was', () => {
    const plan = remindPlan('', true, now);
    expect(remindDone(plan, at)).toBe('cleared');
    expect(remindNote('cleared', null)).toBe('Follow-up reminder cleared.');
    expect(remindDone(plan, null)).toBe('empty');
    expect(remindNote('empty', null)).toBeNull();
  });

  it('refuses a time that has passed and an empty box, and writes no note', () => {
    expect(remindDone(remindPlan('2026-12-17T09:00', false, now), null)).toBe('bad');
    expect(remindDone(remindPlan('', false, now), at)).toBe('empty');
    expect(remindNote('bad', null)).toBeNull();
  });

  it('says what happened, in plain words', () => {
    expect(remindDoneWords('set', at)).toEqual({ tone: 'ok', text: 'Saved. The reminder is set for Fri, Dec 18, 2:00 PM.' });
    expect(remindDoneWords('moved', at)?.tone).toBe('ok');
    expect(remindDoneWords('cleared', null)).toEqual({ tone: 'ok', text: 'Saved. The reminder is cleared.' });
    expect(remindDoneWords('empty', null)?.tone).toBe('bad');
    expect(remindDoneWords('bad', null)?.text).toContain('had already passed');
    expect(remindDoneWords(undefined, at)).toBeNull();
    expect(remindDoneWords('nonsense', at)).toBeNull();
    // An address opened later, after the reminder is gone, says nothing rather than a wrong time.
    expect(remindDoneWords('set', null)).toBeNull();
  });
});

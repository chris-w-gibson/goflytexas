import { describe, expect, it } from 'vitest';
import {
  afterTakenCall,
  comingUp,
  comingUpOwing,
  dayOffRange,
  dayOffWords,
  everyoneComingUp,
  isOff,
  leadRecipients,
  moved,
  nextUp,
  nextUpOwing,
  offThrough,
  orderForNewcomer,
  owedWords,
  pointerAfter,
  whatTheyDid,
  type DayOff,
  type Pointer,
  type RotationPerson,
} from '../rotation';

// Jim 2026-11-22: "a batter's list… it doesn't reset each day. It just goes
// down the list in order and then goes back to the top."
const mark: RotationPerson = { id: 'mark', name: 'Mark', email: 'mark@example.com', order: 1 };
const jim: RotationPerson = { id: 'jim', name: 'Jim', email: 'jim@example.com', order: 2 };
const kristen: RotationPerson = { id: 'kristen', name: 'Kristen', email: 'kristen@example.com', order: 3 };
const team = [kristen, mark, jim];
const nobodyYet: Pointer = { userId: null, position: null };
const today = '2026-11-23';
const off = (userId: string, startDay: string, endDay: string): DayOff => ({
  id: `${userId}-${startDay}`,
  userId,
  startDay,
  endDay,
  note: null,
});

describe('nextUp', () => {
  it('starts at the top of the list', () => {
    expect(nextUp(team, nobodyYet, today, [])).toEqual(mark);
  });

  it('gives two leads in a row to two different people, and returns to the top after the last', () => {
    const handed: string[] = [];
    let pointer = nobodyYet;
    for (let i = 0; i < 5; i++) {
      const person = nextUp(team, pointer, today, [])!;
      handed.push(person.name);
      pointer = pointerAfter(person);
    }
    expect(handed).toEqual(['Mark', 'Jim', 'Kristen', 'Mark', 'Jim']);
  });

  it('carries on from where it left off on a later day', () => {
    expect(nextUp(team, pointerAfter(jim), '2026-12-01', [])).toEqual(kristen);
  });

  it('passes over someone on a day off and comes back to them in their place', () => {
    const jimOff = [off('jim', today, today)];
    expect(nextUp(team, pointerAfter(mark), today, jimOff)).toEqual(kristen);
    expect(nextUp(team, pointerAfter(mark), '2026-11-24', jimOff)).toEqual(jim);
  });

  it('gives nobody the lead when everyone is off or the list is empty', () => {
    const allOff = team.map((p) => off(p.id, today, today));
    expect(nextUp(team, nobodyYet, today, allOff)).toBeNull();
    expect(nextUp([], nobodyYet, today, [])).toBeNull();
  });

  it('carries on from the place of someone who has left the rotation', () => {
    expect(nextUp([mark, kristen], pointerAfter(jim), today, [])).toEqual(kristen);
    expect(nextUp([mark, jim], pointerAfter(kristen), today, [])).toEqual(mark);
  });
});

describe('comingUp', () => {
  it('lists the next people in turn, repeating a short list', () => {
    const names = comingUp([mark, jim], pointerAfter(mark), today, [], 3).map((p) => p.name);
    expect(names).toEqual(['Jim', 'Mark', 'Jim']);
  });
});

describe('days off', () => {
  it('counts the first and the last day of a range', () => {
    const week = [off('jim', '2026-11-26', '2026-11-29')];
    expect(['2026-11-25', '2026-11-26', '2026-11-29', '2026-11-30'].map((d) => isOff('jim', d, week))).toEqual([
      false,
      true,
      true,
      false,
    ]);
    expect(isOff('mark', '2026-11-27', week)).toBe(false);
  });

  it('reads ranges that touch as one stretch', () => {
    const two = [off('jim', '2026-11-23', '2026-11-24'), off('jim', '2026-11-25', '2026-11-27')];
    expect(offThrough('jim', today, two)).toBe('2026-11-27');
    expect(offThrough('jim', '2026-11-28', two)).toBeNull();
  });

  it('takes one day or a range, and refuses an end before the start', () => {
    expect(dayOffRange('2026-11-26', '')).toEqual({ startDay: '2026-11-26', endDay: '2026-11-26' });
    expect(dayOffRange('2026-11-26', '2026-11-29')).toEqual({ startDay: '2026-11-26', endDay: '2026-11-29' });
    expect(dayOffRange('2026-11-26', '2026-11-25')).toBeNull();
    expect(dayOffRange('next week', '')).toBeNull();
  });

  it('prints one day as a day and a range as a range', () => {
    expect(dayOffWords({ startDay: '2026-11-26', endDay: '2026-11-26' })).toBe('Nov 26');
    expect(dayOffWords({ startDay: '2026-11-26', endDay: '2026-11-29' })).toBe('Nov 26 to Nov 29');
  });
});

describe('the order of the list', () => {
  it('swaps a person with the one above', () => {
    expect(moved(team, 'jim', 'up')).toEqual([
      { id: 'jim', order: 1 },
      { id: 'mark', order: 2 },
    ]);
  });

  it('changes nothing at either end', () => {
    expect(moved(team, 'mark', 'up')).toEqual([]);
    expect(moved(team, 'kristen', 'down')).toEqual([]);
  });

  it('puts a newcomer at the end', () => {
    expect(orderForNewcomer(team)).toBe(4);
    expect(orderForNewcomer([])).toBe(1);
  });
});

describe('whatTheyDid', () => {
  const waiting = { status: 'new', firstContactedAt: null, lastNote: null };

  it('says nothing has been done on a lead nobody touched', () => {
    expect(whatTheyDid(waiting)).toEqual({ text: 'Nothing yet', who: null, done: false });
  });

  it('shows the latest note and who wrote it', () => {
    const note = { authorName: 'Mark King', body: 'Made contact by phone\n— coming out on the first' };
    expect(whatTheyDid({ status: 'contacted', firstContactedAt: new Date(0), lastNote: note })).toEqual({
      text: 'Made contact by phone — coming out on the first',
      who: 'Mark King',
      done: true,
    });
  });

  it('says so when a lead was only marked contacted', () => {
    expect(whatTheyDid({ ...waiting, status: 'contacted', firstContactedAt: new Date(0) }).text).toBe(
      'Marked contacted, no note',
    );
  });

  it('leads with Converted on a converted lead', () => {
    expect(whatTheyDid({ ...waiting, status: 'converted' }).text).toBe('Converted');
    const note = { authorName: 'Jim', body: 'Booked a discovery flight' };
    expect(whatTheyDid({ status: 'converted', firstContactedAt: new Date(0), lastNote: note }).text).toBe(
      'Converted. Booked a discovery flight',
    );
  });
});

describe('leadRecipients', () => {
  const inbox = 'info@goflytexas.com';

  it('sends to the person the lead went to and copies nobody', () => {
    expect(leadRecipients(mark, [inbox, 'owner@example.com'])).toEqual({ to: [mark.email] });
  });

  it('sends to the shared inbox alone when nobody took the lead', () => {
    expect(leadRecipients(null, [inbox, 'Info@GoFlyTexas.com'])).toEqual({ to: [inbox] });
  });

  it('sends once when the person the lead went to uses the shared inbox', () => {
    expect(leadRecipients({ email: 'Info@goflytexas.com' }, [inbox])).toEqual({ to: ['Info@goflytexas.com'] });
  });

  it('sends to everyone on the shared list when nobody took the lead', () => {
    expect(leadRecipients(null, [inbox, 'second@example.com'])).toEqual({ to: [inbox, 'second@example.com'] });
  });
});

// Jim 2026-11-27: "it skips them if they didn't answer the phone and it just
// goes to the next person. So that means the third person is getting a lead now."
describe('a ring nobody took', () => {
  it('lists every working person once, from whoever is next', () => {
    expect(everyoneComingUp(team, pointerAfter(mark), today, []).map((p) => p.id)).toEqual(['jim', 'kristen', 'mark']);
    expect(everyoneComingUp(team, pointerAfter(mark), today, [off('jim', today, today)]).map((p) => p.id)).toEqual([
      'kristen',
      'mark',
    ]);
    expect(everyoneComingUp([], nobodyYet, today, [])).toEqual([]);
  });
});

// Jim 2026-12-01: "The original person who was up in rotation should remain the
// next up because they got skipped and the following one up who got the call
// should be skipped on the list."
describe('a call taken out of turn', () => {
  it('leaves the list where it was and the taker owing a turn', () => {
    // Mark is up. He does not pick up; Jim takes the call.
    expect(afterTakenCall(team, nobodyYet, today, [], [], 'jim')).toEqual({ pointer: nobodyYet, owed: ['jim'] });
  });

  it('then goes Mark, past Jim, to Kristen, and Jim is back in the list the round after', () => {
    const after = afterTakenCall(team, nobodyYet, today, [], [], 'jim');
    expect(comingUpOwing(team, after.pointer, today, [], after.owed, 5).map((p) => p.id)).toEqual([
      'mark',
      'kristen',
      'mark',
      'jim',
      'kristen',
    ]);
  });

  it('spends the turn owed when the walk reaches that person', () => {
    const first = nextUpOwing(team, nobodyYet, today, [], ['jim']);
    expect([first.person?.id, first.owed]).toEqual(['mark', ['jim']]);
    const second = nextUpOwing(team, pointerAfter(mark), today, [], first.owed);
    expect([second.person?.id, second.owed]).toEqual(['kristen', []]);
  });

  it('a call taken by the person whose turn it was is simply their turn', () => {
    expect(afterTakenCall(team, nobodyYet, today, [], [], 'mark')).toEqual({ pointer: pointerAfter(mark), owed: [] });
  });

  it('keeps a debt for someone who is off today until the day they are back', () => {
    const jimOff = [off('jim', today, today)];
    const next = nextUpOwing(team, pointerAfter(mark), today, jimOff, ['jim']);
    expect([next.person?.id, next.owed]).toEqual(['kristen', ['jim']]);
  });

  it('still hands the lead to someone when everyone working owes a turn, and settles the debts', () => {
    const next = nextUpOwing([mark, jim], nobodyYet, today, [], ['mark', 'jim']);
    expect([next.person?.id, next.owed]).toEqual(['mark', []]);
    expect(nextUpOwing([mark], nobodyYet, today, [off('mark', today, today)], [])).toEqual({ person: null, owed: [] });
  });

  it('with nobody owing, is the plain next person', () => {
    expect(nextUpOwing(team, pointerAfter(mark), today, [], []).person).toEqual(nextUp(team, pointerAfter(mark), today, []));
  });

  it('changes nothing for someone who is not in the rotation', () => {
    expect(afterTakenCall(team, pointerAfter(mark), today, [], ['jim'], 'stranger')).toEqual({
      pointer: pointerAfter(mark),
      owed: ['jim'],
    });
  });

  it('says on the On call page who is passed over', () => {
    expect(owedWords(team, ['jim'])).toEqual(['Jim took a call that was not their turn and is passed over once.']);
    expect(owedWords(team, ['jim', 'jim'])).toEqual(['Jim took a call that was not their turn and is passed over 2 times.']);
    expect(owedWords(team, [])).toEqual([]);
  });
});

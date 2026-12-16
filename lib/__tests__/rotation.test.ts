import { describe, expect, it } from 'vitest';
import {
  afterTakenCall,
  comingUp,
  comingUpOwing,
  dayOffRange,
  dayOffWords,
  everyoneComingUp,
  isOff,
  junkWords,
  leadMovesToTaker,
  leadRecipients,
  makeUpWords,
  moved,
  nextLead,
  nextUp,
  nextUpOwing,
  offThrough,
  orderForNewcomer,
  owedWords,
  pointerAfter,
  softMakeUpWords,
  turnBackForJunk,
  turnGivenBack,
  turnToMakeUp,
  whatTheyDid,
  withMakeUp,
  withoutMakeUp,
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
    expect(afterTakenCall(team, nobodyYet, today, [], [], 'jim')).toEqual({ pointer: nobodyYet, owed: ['jim'], makeUp: [] });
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
    expect(afterTakenCall(team, nobodyYet, today, [], [], 'mark')).toEqual({ pointer: pointerAfter(mark), owed: [], makeUp: [] });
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
      makeUp: [],
    });
  });

  it('says on the On call page who is passed over', () => {
    expect(owedWords(team, ['jim'])).toEqual(['Jim took a call that was not their turn and is passed over once.']);
    expect(owedWords(team, ['jim', 'jim'])).toEqual(['Jim took a call that was not their turn and is passed over 2 times.']);
    expect(owedWords(team, [])).toEqual([]);
  });
});

// Jim 2026-12-15, with a picture of the On call page saying Trent gets the next lead:
// "Because the last lead ended up with Trent taking the call shouldn't the next lead go to
// Kristin and then skip Trent? Otherwise Trent will get two in a row and Kristine
// essentially gets skipped." What had happened: a caller asked for a person, nobody picked
// up, and the lead went to Kristin, whose turn it was. He rang again four minutes later
// and Trent took the call.
describe('a turn to make up', () => {
  const kristin: RotationPerson = { id: 'kristin', name: 'Kristin Mader', email: 'k@example.com', order: 13 };
  const trent: RotationPerson = { id: 'trent', name: 'Trent Wilcox', email: 't@example.com', order: 14 };
  const markK: RotationPerson = { id: 'markk', name: 'Mark King', email: 'm@example.com', order: 17 };
  const logan: RotationPerson = { id: 'logan', name: 'Logan Daniels', email: 'l@example.com', order: 10 };
  const list = [logan, kristin, trent, markK];
  const ids = (people: RotationPerson[]) => people.map((p) => p.id);

  // Where the list stood when the caller rang again: Kristin had just been sent the lead.
  const afterKristin = pointerAfter(kristin);

  it("the day's own case: the next lead goes to Kristin, then past Trent to Mark", () => {
    // Trent was up and took the call: that was his turn.
    const taken = afterTakenCall(list, afterKristin, today, [], [], 'trent');
    expect(taken).toEqual({ pointer: pointerAfter(trent), owed: [], makeUp: [] });
    // Kristin's turn bought her nothing: she makes it up.
    const makeUp = withMakeUp(list, taken.makeUp, 'kristin');
    expect(ids(comingUpOwing(list, taken.pointer, today, [], taken.owed, 5, makeUp))).toEqual([
      'kristin',
      'markk',
      'logan',
      'kristin',
      'trent',
    ]);
  });

  it('a make-up lead does not move the list, and is spent once', () => {
    const turns = { pointer: pointerAfter(trent), owed: [], makeUp: ['kristin'] };
    const first = nextLead(list, turns, today, []);
    expect([first.person?.id, first.pointer, first.makeUp]).toEqual(['kristin', pointerAfter(trent), []]);
    const second = nextLead(list, first, today, []);
    expect([second.person?.id, second.pointer]).toEqual(['markk', pointerAfter(markK)]);
  });

  it('when the taker was not the one up, the taker owes a turn and the first owner still goes first', () => {
    // Trent is up; Mark takes the caller\'s second call.
    const taken = afterTakenCall(list, afterKristin, today, [], [], 'markk');
    expect(taken).toEqual({ pointer: afterKristin, owed: ['markk'], makeUp: [] });
    const makeUp = withMakeUp(list, taken.makeUp, 'kristin');
    expect(ids(comingUpOwing(list, taken.pointer, today, [], taken.owed, 4, makeUp))).toEqual([
      'kristin',
      'trent',
      'logan',
      'kristin',
    ]);
  });

  it('still works when other leads were handed out in between', () => {
    // The list has moved on to Logan since Kristin was sent the lead.
    const turns = { pointer: pointerAfter(logan), owed: [], makeUp: ['kristin'] };
    expect(ids(comingUpOwing(list, turns.pointer, today, [], turns.owed, 4, turns.makeUp))).toEqual([
      'kristin',
      'kristin',
      'trent',
      'markk',
    ]);
  });

  it('someone making up a turn who takes a call spends it', () => {
    const taken = afterTakenCall(list, pointerAfter(trent), today, [], [], 'kristin', ['kristin']);
    expect(taken).toEqual({ pointer: pointerAfter(trent), owed: [], makeUp: [] });
  });

  it('keeps the turn for someone who is off today, and the list carries on meanwhile', () => {
    const kristinOff = [off('kristin', today, today)];
    const next = nextLead(list, { pointer: pointerAfter(trent), owed: [], makeUp: ['kristin'] }, today, kristinOff);
    expect([next.person?.id, next.makeUp]).toEqual(['markk', ['kristin']]);
  });

  it('drops the turn of someone who has left the rotation', () => {
    const next = nextLead([logan, trent, markK], { pointer: pointerAfter(trent), owed: [], makeUp: ['kristin'] }, today, []);
    expect([next.person?.id, next.makeUp]).toEqual(['markk', []]);
    expect(withMakeUp(list, [], 'stranger')).toEqual([]);
  });

  it('with nobody making up a turn, is the list as it was', () => {
    const next = nextLead(list, { pointer: afterKristin, owed: ['trent'] }, today, []);
    const plain = nextUpOwing(list, afterKristin, today, [], ['trent']);
    expect([next.person, next.owed]).toEqual([plain.person, plain.owed]);
    expect(nextLead([], { pointer: nobodyYet, owed: [], makeUp: ['kristin'] }, today, []).person).toBeNull();
  });

  it('says on the On call page who goes first and why', () => {
    expect(makeUpWords(list, ['kristin'])).toEqual([
      "Kristin Mader gets the next lead ahead of the list: a lead sent to them did not count as their turn (it went to whoever took that caller's next call, or it was junk).",
    ]);
    expect(makeUpWords(list, ['kristin', 'kristin'])[0]).toContain('gets the next 2 leads ahead of the list');
    expect(makeUpWords(list, [])).toEqual([]);
  });

  describe('when a lead moves to whoever took the call', () => {
    const lead = { ownerId: 'kristin', firstContactedAt: null as Date | null, source: 'phone', soft: false };

    it('moves when it sits with somebody else who has not reached the caller', () => {
      expect(leadMovesToTaker(lead, 'trent')).toBe(true);
    });

    it('stays when its owner took the call, has already reached the caller, or there is no owner', () => {
      expect(leadMovesToTaker(lead, 'kristin')).toBe(false);
      expect(leadMovesToTaker({ ...lead, firstContactedAt: new Date() }, 'trent')).toBe(false);
      expect(leadMovesToTaker({ ...lead, ownerId: null }, 'trent')).toBe(false);
    });

    it('gives a turn back only for a lead the rotation handed out', () => {
      expect(turnToMakeUp(lead)).toBe('kristin');
      expect(turnToMakeUp({ ...lead, source: 'web' })).toBe('kristin');
      expect(turnToMakeUp({ ...lead, source: 'manual' })).toBeNull();
      expect(turnToMakeUp({ ...lead, soft: true })).toBeNull();
      expect(turnToMakeUp({ ...lead, ownerId: null })).toBeNull();
    });
  });

  // Jim 2026-12-16 (Suggestions): "someone selling something or offering to provide a
  // service… I also dont want to it to take the turn from the lead distribution for
  // that person."
  describe('when a lead turns out to be junk', () => {
    const lead = { ownerId: 'kristin', source: 'web', soft: false };

    it('gives the turn back on the list the lead came from', () => {
      expect(turnBackForJunk(lead)).toEqual({ userId: 'kristin', list: 'regular' });
      expect(turnBackForJunk({ ...lead, source: 'phone', soft: true })).toEqual({ userId: 'kristin', list: 'soft' });
    });

    it('gives nothing back for a typed-in lead or a lead nobody holds', () => {
      expect(turnBackForJunk({ ...lead, source: 'manual' })).toBeNull();
      expect(turnBackForJunk({ ...lead, ownerId: null })).toBeNull();
    });

    it('puts the person ahead of the list for the next lead', () => {
      const back = turnGivenBack(list, { owed: [], makeUp: [] }, 'kristin');
      expect(back).toEqual({ owed: [], makeUp: ['kristin'] });
      // Trent's turn is next on the list; Kristin goes first and the list does not move for it.
      const next = nextLead(list, { pointer: afterKristin, ...back }, today, []);
      expect([next.person?.id, next.pointer, next.makeUp]).toEqual(['kristin', afterKristin, []]);
    });

    it('cancels a turn they owe before it puts them ahead', () => {
      expect(turnGivenBack(list, { owed: ['trent', 'kristin'], makeUp: [] }, 'kristin')).toEqual({
        owed: ['trent'],
        makeUp: [],
      });
    });

    it('changes nothing for someone who has left the rotation', () => {
      expect(turnGivenBack(list, { owed: ['stranger'], makeUp: [] }, 'stranger')).toEqual({
        owed: ['stranger'],
        makeUp: [],
      });
    });

    it('takes the turn away again on "not junk" only while it is unused', () => {
      expect(withoutMakeUp(['kristin', 'trent', 'kristin'], 'kristin')).toEqual(['kristin', 'trent']);
      expect(withoutMakeUp(['trent'], 'kristin')).toEqual(['trent']);
    });

    it('says what happened to the turn', () => {
      expect(junkWords({ name: 'Kristin Mader', list: 'regular' })).toBe(
        "Marked as junk and archived. It did not count as Kristin Mader's turn: Kristin Mader gets the next lead ahead of the list.",
      );
      expect(junkWords({ name: 'Trent Wilcox', list: 'soft' })).toContain('gets the next soft lead ahead of the list');
      expect(junkWords(null)).toBe('Marked as junk and archived.');
      expect(softMakeUpWords(list, ['trent'])).toEqual([
        'Trent Wilcox gets the next soft lead ahead of the list: a soft lead sent to them was junk.',
      ]);
    });
  });
});

import { describe, expect, it } from 'vitest';
import {
  NO_POST_MARKS,
  nextPostMarks,
  parseFilter,
  postAskFromForm,
  postState,
  postStateWords,
  type PostMarks,
} from '../media/rules';

// Jim 2026-11-27: whoever adds something says "we want to post this", an admin
// signs it off, and after that someone who is not an admin can post it.

const T1 = new Date('2026-11-28T15:00:00Z');
const T2 = new Date('2026-11-29T15:00:00Z');
const STAFF = { role: 'staff' as const, name: 'Lindsey' };
const ADMIN = { role: 'admin' as const, name: 'Mark King' };

const form = (fields: Record<string, string>) => (name: string) => fields[name] ?? null;

const waiting: PostMarks = { ...NO_POST_MARKS, postRequestedAt: T1, postRequestedByName: 'Lindsey' };
const signed: PostMarks = { ...waiting, clearedToPost: true, clearedAt: T2, clearedByName: 'Mark King' };

describe('postState', () => {
  it('reads nothing, waiting and OK', () => {
    expect([postState(NO_POST_MARKS), postState(waiting), postState(signed)]).toEqual(['none', 'waiting', 'ok']);
  });

  it('an item ticked before the sign-off existed is still OK', () => {
    expect(postState({ clearedToPost: true, postRequestedAt: null })).toBe('ok');
  });
});

describe('postAskFromForm', () => {
  it('reads a tick only when the box was on the form', () => {
    expect(postAskFromForm(form({}), 'staff')).toEqual({});
    expect(postAskFromForm(form({ has_wants: '1' }), 'staff')).toEqual({ wants: false });
    expect(postAskFromForm(form({ has_wants: '1', wants: 'on' }), 'staff')).toEqual({ wants: true });
  });

  it('never reads the sign-off from someone who is not an admin', () => {
    expect(postAskFromForm(form({ has_cleared: '1', cleared: 'on' }), 'staff')).toEqual({});
    expect(postAskFromForm(form({ has_cleared: '1', cleared: 'on' }), 'admin')).toEqual({ cleared: true });
  });
});

describe('nextPostMarks', () => {
  it('staff marks an item to post, with their name and the time', () => {
    expect(nextPostMarks(NO_POST_MARKS, STAFF, { wants: true }, T1)).toEqual(waiting);
  });

  it('staff cannot sign off, even when the request says so', () => {
    const out = nextPostMarks(NO_POST_MARKS, STAFF, { wants: true, cleared: true }, T1);
    expect(out.clearedToPost).toBe(false);
    expect(postState(out)).toBe('waiting');
  });

  it('an admin signs off a waiting item and the ask stays on record', () => {
    expect(nextPostMarks(waiting, ADMIN, { wants: true, cleared: true }, T2)).toEqual(signed);
  });

  it('an admin can sign off an item nobody asked for', () => {
    const out = nextPostMarks(NO_POST_MARKS, ADMIN, { cleared: true }, T2);
    expect(out).toEqual({ ...NO_POST_MARKS, clearedToPost: true, clearedAt: T2, clearedByName: 'Mark King' });
  });

  it('saving a note changes nothing when no box was on the form', () => {
    expect(nextPostMarks(signed, STAFF, {}, T2)).toEqual(signed);
    expect(nextPostMarks(waiting, ADMIN, {}, T2)).toEqual(waiting);
  });

  it('a second save does not move the first name or time', () => {
    const again = nextPostMarks(waiting, { role: 'staff', name: 'Jim Lewis' }, { wants: true }, T2);
    expect(again).toEqual(waiting);
    expect(nextPostMarks(signed, { role: 'admin', name: 'Chris Gibson' }, { cleared: true }, T2)).toEqual(signed);
  });

  it('the ask can be taken back before it is signed off', () => {
    expect(nextPostMarks(waiting, STAFF, { wants: false }, T2)).toEqual(NO_POST_MARKS);
  });

  it('staff cannot take a signed-off item off the OK list', () => {
    expect(nextPostMarks(signed, STAFF, { wants: false, cleared: false }, T2)).toEqual(signed);
  });

  it('an admin taking the sign-off back clears the ask too', () => {
    expect(nextPostMarks(signed, ADMIN, { cleared: false }, T2)).toEqual(NO_POST_MARKS);
  });

  it('an admin saving a waiting item without the tick leaves it waiting', () => {
    expect(nextPostMarks(waiting, ADMIN, { wants: true, cleared: false }, T2)).toEqual(waiting);
  });
});

describe('postStateWords', () => {
  it('says where the item stands and who did what', () => {
    expect(postStateWords(NO_POST_MARKS)).toBe('Not marked for posting.');
    expect(postStateWords(waiting)).toBe('Lindsey wants this posted. Waiting for an admin to sign it off.');
    expect(postStateWords(signed)).toBe('OK to post. Signed off by Mark King.');
  });

  it('an item ticked before names were kept reads plainly', () => {
    expect(postStateWords({ ...NO_POST_MARKS, clearedToPost: true })).toBe('OK to post.');
  });
});

describe('parseFilter', () => {
  it('reads the waiting list', () => {
    expect(parseFilter('waiting')).toBe('waiting');
  });
});

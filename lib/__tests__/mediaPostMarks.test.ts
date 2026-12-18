import { describe, expect, it } from 'vitest';
import { NO_POST_MARKS, parseFilter, readyFromForm, readyMarks, readyWords, type PostMarks } from '../media/rules';

// Jim 2026-12-01, with a picture of the "OK to post publicly" tick: "any media
// placed in here is for use in social media so I would like to remove this",
// then "get that made ready checkbox added and have it per each line".

const T1 = new Date('2026-11-29T15:00:00Z');
const T2 = new Date('2026-12-02T15:00:00Z');
const form = (fields: Record<string, string>) => (name: string) => fields[name] ?? null;

const ready: PostMarks = { ...NO_POST_MARKS, clearedToPost: true, clearedAt: T1, clearedByName: 'Mark King' };
const asked: PostMarks = { ...NO_POST_MARKS, postRequestedAt: T1, postRequestedByName: 'Lindsey' };

describe('readyMarks', () => {
  it('anyone ticks an item ready, and the mark keeps who and when', () => {
    expect(readyMarks(NO_POST_MARKS, 'Lindsey', true, T2)).toEqual({
      ...NO_POST_MARKS,
      clearedToPost: true,
      clearedAt: T2,
      clearedByName: 'Lindsey',
    });
  });

  it('taking the tick off clears it', () => {
    expect(readyMarks(ready, 'Lindsey', false, T2)).toEqual(NO_POST_MARKS);
  });

  it('a save that does not change the tick keeps who set it', () => {
    expect([readyMarks(ready, 'Lindsey', true, T2), readyMarks(NO_POST_MARKS, 'Lindsey', false, T2)]).toEqual([
      ready,
      NO_POST_MARKS,
    ]);
  });

  it('a save with no tick on the form changes nothing', () => {
    expect([readyMarks(ready, 'Lindsey', undefined, T2), readyMarks(asked, 'Lindsey', undefined, T2)]).toEqual([ready, asked]);
  });

  it('an old "we want to post this" is dropped when the item is ticked ready', () => {
    expect(readyMarks(asked, 'Mark King', true, T2)).toEqual({
      ...NO_POST_MARKS,
      clearedToPost: true,
      clearedAt: T2,
      clearedByName: 'Mark King',
    });
  });
});

describe('readyFromForm', () => {
  it('reads a ticked box, an unticked box, and a form without the box', () => {
    expect([
      readyFromForm(form({ has_ready: '1', ready: 'on' })),
      readyFromForm(form({ has_ready: '1' })),
      readyFromForm(form({ ready: 'on' })),
    ]).toEqual([true, false, undefined]);
  });
});

describe('readyWords', () => {
  it('says whether it is ready and who marked it', () => {
    expect([readyWords(ready), readyWords({ clearedToPost: true, clearedByName: null }), readyWords(NO_POST_MARKS)]).toEqual([
      'Ready to post on social media. Marked by Mark King.',
      'Ready to post on social media.',
      'Not marked ready to post on social media.',
    ]);
  });
});

describe('the Ready to post list', () => {
  it('opens from its link, and an old waiting-for-sign-off link opens everything', () => {
    expect([parseFilter('cleared'), parseFilter('waiting')]).toEqual(['cleared', 'all']);
  });
});

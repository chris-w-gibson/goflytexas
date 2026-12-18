import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  NOT_POSTED,
  POST_PLACES,
  parseFilter,
  placesFromForm,
  postedBadge,
  postedMarks,
  postedWords,
} from '../media/rules';

const src = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
// 3:30 PM Central on Dec 19 (9:30 PM UTC); and 11:30 PM Central the same day, which is Dec 20 in UTC.
const AFTERNOON = new Date('2026-12-19T21:30:00Z');
const LATE = new Date('2026-12-20T05:30:00Z');

describe('GFT-1217-07: a person posts by hand and marks the file as posted', () => {
  it('keeps who, when and where', () => {
    expect(postedMarks('Kristin Mader', ['Instagram'], AFTERNOON)).toEqual({
      postedAt: AFTERNOON,
      postedByName: 'Kristin Mader',
      postedWhere: 'Instagram',
    });
  });

  it('names two places in the order the page lists them, whatever order they were ticked', () => {
    expect(postedMarks('Trent', ['Facebook', 'Instagram'], AFTERNOON).postedWhere).toBe('Instagram and Facebook');
  });

  it('takes a mark with no place ticked', () => {
    const m = postedMarks('Trent', [], AFTERNOON);
    expect(m.postedWhere).toBeNull();
    expect(postedWords(m)).toBe('Posted, Dec 19 by Trent.');
    expect(postedBadge(m)).toBe('Posted');
  });

  it('ignores a place the page does not offer, and a place sent twice', () => {
    expect(placesFromForm(['Instagram', 'Instagram', 'MySpace', 7, null])).toEqual(['Instagram']);
    expect(postedMarks('Trent', ['<b>x</b>'], AFTERNOON).postedWhere).toBeNull();
    expect([...POST_PLACES]).toEqual(['Instagram', 'Facebook']);
  });

  it('prints the Central day, not the UTC one', () => {
    const m = postedMarks('Kristin Mader', ['Instagram', 'Facebook'], LATE);
    expect(postedWords(m)).toBe('Posted on Instagram and Facebook, Dec 19 by Kristin Mader.');
    expect(postedBadge(m)).toBe('Posted · Instagram and Facebook');
  });

  it('says nothing about a file that is not posted', () => {
    expect(postedWords(NOT_POSTED)).toBeNull();
    expect(postedBadge(NOT_POSTED)).toBeNull();
  });

  it('has a list of what is ready and not posted yet, and a list of what is posted', () => {
    expect(parseFilter('to-post')).toBe('to-post');
    expect(parseFilter('posted')).toBe('posted');
    expect(parseFilter('cleared')).toBe('cleared');
    expect(parseFilter('nonsense')).toBe('all');
    const store = src('lib/media/store.ts');
    expect(store).toContain("filter === 'to-post'");
    expect(store).toContain('and(eq(mediaItems.clearedToPost, true), isNull(mediaItems.postedAt))');
    expect(store).toContain('isNotNull(mediaItems.postedAt)');
  });

  it('the page has the form, the way back and the mark on the picture', () => {
    const page = src('app/admin/media/page.tsx');
    for (const id of ['media-post-form', 'media-post', 'media-unpost', 'media-posted-state', 'media-posted-badge']) {
      expect(page).toContain(`data-testid="${id}"`);
    }
    expect(page).toContain("key: 'to-post'");
    expect(page).toContain("key: 'posted'");
  });

  it('a form sent twice changes nothing, and posting does not touch the ready mark', () => {
    const actions = src('app/admin/media/actions.ts');
    expect(actions).toContain('if (undo ? !item.postedAt : Boolean(item.postedAt)) return;');
    const action = actions.slice(actions.indexOf('export async function markPostedAction'), actions.indexOf('export async function deleteMediaAction'));
    expect(action).not.toContain('clearedToPost');
  });

  it('comes with a migration that adds the three columns the table reads', () => {
    const sql = src('drizzle/0025_media_posted.sql');
    const schema = src('lib/db/schema.ts');
    for (const col of ['posted_at', 'posted_by_name', 'posted_where']) {
      expect(sql).toContain(`add column if not exists ${col}`);
      expect(schema).toContain(`'${col}'`);
    }
  });
});

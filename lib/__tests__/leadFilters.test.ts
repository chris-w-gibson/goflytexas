import { describe, expect, it } from 'vitest';
import {
  isArchived,
  leadListHref,
  parseLeadListParams,
  phoneSearchDigits,
  subscriptionLabel,
} from '../leadFilters';

// Jim 2026-09-24 (GFT Hub): name search, archive, and subscription kept
// apart from the pipeline status.
describe('parseLeadListParams', () => {
  it('defaults to the active list with no filters', () => {
    expect(parseLeadListParams(undefined)).toEqual({ view: 'active' });
    expect(parseLeadListParams({})).toEqual({ view: 'active' });
  });

  it('reads a pipeline status, a search, and the archived view', () => {
    expect(parseLeadListParams({ status: 'contacted', q: '  Jack ', view: 'archived' })).toEqual({
      status: 'contacted',
      q: 'Jack',
      view: 'archived',
    });
  });

  it('treats the old ?status=unsubscribed link as the subscription filter', () => {
    expect(parseLeadListParams({ status: 'unsubscribed' })).toEqual({
      view: 'active',
      subscribed: false,
    });
  });

  it('reads subscribed=yes|no and ignores junk', () => {
    expect(parseLeadListParams({ subscribed: 'no' }).subscribed).toBe(false);
    expect(parseLeadListParams({ subscribed: 'yes' }).subscribed).toBe(true);
    expect(parseLeadListParams({ subscribed: 'maybe', status: 'bogus', view: 'x' })).toEqual({
      view: 'active',
    });
  });

  it('caps the search text', () => {
    expect(parseLeadListParams({ q: 'a'.repeat(200) }).q).toHaveLength(80);
  });
});

describe('leadListHref', () => {
  it('round-trips the filters', () => {
    const params = parseLeadListParams({ status: 'new', q: 'jack corn', subscribed: 'no' });
    expect(leadListHref(params)).toBe('/admin/leads?status=new&q=jack+corn&subscribed=no');
    expect(parseLeadListParams(Object.fromEntries(new URL('https://x' + leadListHref(params)).searchParams))).toEqual(params);
  });

  it('is the bare list with nothing set', () => {
    expect(leadListHref({ view: 'active' })).toBe('/admin/leads');
    expect(leadListHref({ view: 'archived' })).toBe('/admin/leads?view=archived');
  });
});

describe('labels', () => {
  it('reads subscription off the boolean, never the status', () => {
    expect(subscriptionLabel({ unsubscribed: false })).toBe('Subscribed');
    expect(subscriptionLabel({ unsubscribed: true })).toBe('Unsubscribed');
  });

  it('knows an archived lead by its timestamp', () => {
    expect(isArchived({ archivedAt: null })).toBe(false);
    expect(isArchived({ archivedAt: new Date() })).toBe(true);
  });
});

// Jim 2026-11-22: "who that lead went to".
describe('the went-to filter', () => {
  const mark = '3f2b1c9e-8a4d-4f6b-9c1d-2e5a7b9d0c11';

  it('reads a person or nobody, and drops anything else', () => {
    expect(parseLeadListParams({ owner: mark })).toEqual({ view: 'active', owner: mark });
    expect(parseLeadListParams({ owner: 'none' })).toEqual({ view: 'active', owner: 'none' });
    expect(parseLeadListParams({ owner: "x' or 1=1" })).toEqual({ view: 'active' });
  });

  it('keeps the person in the link beside the other filters', () => {
    expect(leadListHref({ view: 'active', status: 'new', owner: mark })).toBe(
      `/admin/leads?status=new&owner=${mark}`,
    );
  });
});

// Jim 2026-12-02: numbers are printed as (940) 905-3090 and stored as
// 940-905-3090, so a search for a number is matched on its digits.
describe('searching by phone', () => {
  it('reads a number in any shape, whole or the start of one, as its digits', () => {
    expect(['(940) 905-3090', '940-905-3090', '+1 940 905 3090', '(940) 905', '9409', ' 940 '].map(phoneSearchDigits)).toEqual([
      '9409053090',
      '9409053090',
      '9409053090',
      '940905',
      '9409',
      '940',
    ]);
  });

  it('leaves a name, an email and anything too short or too long to the text search', () => {
    expect(['jack', 'jack@example.com', 'Jack 940', '94', '', undefined, '940905309012'].map(phoneSearchDigits)).toEqual([
      null,
      null,
      null,
      null,
      null,
      null,
      null,
    ]);
  });
});


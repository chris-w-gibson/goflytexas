import { describe, expect, it } from 'vitest';
import {
  formatPhoneDisplay,
  leadPhoneKey,
  showPhone,
  telHref,
  formatSpoken,
  isAnonymousCaller,
  lastFour,
  toE164,
} from '../voice/phone';

describe('toE164', () => {
  it('normalizes common US formats', () => {
    expect(toE164('(940) 905-3090')).toBe('+19409053090');
    expect(toE164('940-905-3090')).toBe('+19409053090');
    expect(toE164('9409053090')).toBe('+19409053090');
    expect(toE164('19409053090')).toBe('+19409053090');
    expect(toE164('+1 940 905 3090')).toBe('+19409053090');
  });
  it('rejects garbage, short numbers and anonymous callers', () => {
    expect(toE164('')).toBeNull();
    expect(toE164(null)).toBeNull();
    expect(toE164('12345')).toBeNull();
    expect(toE164('anonymous')).toBeNull();
    expect(toE164('Restricted')).toBeNull();
    expect(toE164('+442071234567')).toBeNull();
  });
});

describe('display + spoken', () => {
  it('formats the web-form shape and the spoken shape', () => {
    expect(formatPhoneDisplay('+19409053090')).toBe('(940) 905-3090');
    expect(formatPhoneDisplay('junk')).toBeNull();
    expect(formatSpoken('+19409053090')).toBe('nine four zero, nine zero five, three zero nine zero');
    expect(lastFour('+19409053090')).toBe('3090');
  });
  it('flags anonymous callers', () => {
    expect(isAnonymousCaller('anonymous')).toBe(true);
    expect(isAnonymousCaller(undefined)).toBe(true);
    expect(isAnonymousCaller('+18175550142')).toBe(false);
  });
});

// Jim 2026-12-02: one printed shape everywhere, (XXX) XXX-XXXX. What a lead's
// phone is stored and looked up by does not change.
describe('one printed shape, one stored shape', () => {
  const shapes = ['+18175550142', '817-555-0142', '(817) 555-0142', '817.555.0142', '1 817 555 0142', '8175550142'];

  it('prints every stored shape the same way', () => {
    expect(shapes.map((s) => formatPhoneDisplay(s))).toEqual(shapes.map(() => '(817) 555-0142'));
  });

  it('keeps the key a lead is stored and matched by', () => {
    expect(shapes.map((s) => leadPhoneKey(s))).toEqual(shapes.map(() => '817-555-0142'));
    expect(leadPhoneKey('555-0142')).toBeNull();
  });

  it('shows what was stored when it is not a US number, and the fallback when there is nothing', () => {
    expect([showPhone('817-555-0142'), showPhone('ext 204'), showPhone(null), showPhone('', '—'), showPhone(null, 'withheld')]).toEqual([
      '(817) 555-0142',
      'ext 204',
      '',
      '—',
      'withheld',
    ]);
  });

  it('dials the full number from any shape', () => {
    expect([telHref('(817) 555-0142'), telHref('817-555-0142'), telHref('nope')]).toEqual(['tel:+18175550142', 'tel:+18175550142', null]);
  });
});

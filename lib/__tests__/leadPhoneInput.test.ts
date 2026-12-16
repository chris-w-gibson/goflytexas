import { describe, expect, it } from 'vitest';
import { leadInputSchema, manualLeadInputSchema, manualPreferredContact } from '../validation';

const base = { name: 'Dana Whitfield', email: 'dana@example.com' };
const phoneOf = (phone: string) => {
  const r = leadInputSchema.safeParse({ ...base, phone });
  return r.success ? r.data.phone : r.error.issues.map((i) => i.message);
};

// Jim 2026-12-02: the boxes now write (XXX) XXX-XXXX. A lead's phone is still
// stored in the one shape the phone pipeline matches repeat callers on, and a
// page somebody loaded before the change still sends the old dashes.
describe('the phone on a lead form', () => {
  it('takes the new shape, the old one and anything else with ten digits, and stores one key', () => {
    expect(['(817) 555-0142', '817-555-0142', '8175550142', '+1 817 555 0142', ' 817.555.0142 '].map(phoneOf)).toEqual([
      '817-555-0142',
      '817-555-0142',
      '817-555-0142',
      '817-555-0142',
      '817-555-0142',
    ]);
  });

  it('refuses what is not a ten-digit number, in plain words', () => {
    expect(['(817) 555-014', '555-0142', 'call me', ''].map(phoneOf)).toEqual([
      ['Enter a ten-digit phone number'],
      ['Enter a ten-digit phone number'],
      ['Enter a ten-digit phone number'],
      ['Enter a ten-digit phone number'],
    ]);
  });
});

// "+ Add lead" shows Phone without a star. The server used the website's rule and
// answered an empty box with an error page.
describe('the phone on a lead someone types in', () => {
  const typed = (phone: unknown) => {
    const r = manualLeadInputSchema.safeParse({ ...base, phone });
    return r.success ? r.data.phone ?? 'none' : r.error.issues.map((i) => i.message);
  };

  it('takes an empty box as no phone', () => {
    expect(['', '   ', null, undefined].map(typed)).toEqual(['none', 'none', 'none', 'none']);
  });

  it('still stores a typed number as the one key, and refuses what is not ten digits', () => {
    expect(typed('(817) 555-0142')).toBe('817-555-0142');
    expect(typed('555-0142')).toEqual(['Enter a ten-digit phone number']);
  });

  it('leaves the website form as it was: a phone is needed there', () => {
    expect(phoneOf('')).toEqual(['Enter a ten-digit phone number']);
  });

  it('reaches a lead with no phone by email, whatever was ticked', () => {
    expect(manualPreferredContact('phone', undefined)).toBe('email');
    expect(manualPreferredContact(undefined, undefined)).toBe('email');
    expect(manualPreferredContact(undefined, '817-555-0142')).toBe('phone');
    expect(manualPreferredContact('email', '817-555-0142')).toBe('email');
  });
});

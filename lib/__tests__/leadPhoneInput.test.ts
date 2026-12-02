import { describe, expect, it } from 'vitest';
import { leadInputSchema } from '../validation';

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

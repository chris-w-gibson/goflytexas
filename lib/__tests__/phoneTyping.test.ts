import { describe, expect, it } from 'vitest';
import { PHONE_PLACEHOLDER, PHONE_TYPED_PATTERN, PHONE_TYPED_RE, formatPhoneTyping } from '../phoneTyping';
import { checkCell } from '../userPhone';

// Jim 2026-12-02: "make sure all phone number formats are universal on
// everything… (XXX) XXX-XXXX".
describe('formatPhoneTyping', () => {
  it('writes the brackets and the dash as the digits arrive', () => {
    const typed = ['8', '81', '817', '8175', '81755', '817555', '8175550', '81755501', '817555014', '8175550142'];
    expect(typed.map(formatPhoneTyping)).toEqual([
      '(8',
      '(81',
      '(817',
      '(817) 5',
      '(817) 55',
      '(817) 555',
      '(817) 555-0',
      '(817) 555-01',
      '(817) 555-014',
      '(817) 555-0142',
    ]);
  });

  it('reads a pasted number in any common shape as the same number', () => {
    const pasted = ['(817) 555-0142', '817-555-0142', '817.555.0142', '+1 817 555 0142', '1-817-555-0142', ' 8175550142 '];
    expect(pasted.map(formatPhoneTyping)).toEqual(pasted.map(() => '(817) 555-0142'));
  });

  it('drops what cannot be part of a ten-digit number', () => {
    expect([formatPhoneTyping('817-555-0142 ext 9'), formatPhoneTyping('abc'), formatPhoneTyping(null)]).toEqual([
      '(817) 555-0142',
      '',
      '',
    ]);
  });

  it('never gets stuck on punctuation: every backspace takes a digit with it', () => {
    // What the box holds after one backspace, fed back through the formatter.
    const steps = ['(817) 555-0142'];
    while (steps[steps.length - 1] !== '') {
      const last = steps[steps.length - 1];
      steps.push(formatPhoneTyping(last.slice(0, -1)));
    }
    expect(steps).toEqual([
      '(817) 555-0142',
      '(817) 555-014',
      '(817) 555-01',
      '(817) 555-0',
      '(817) 555',
      '(817) 55',
      '(817) 5',
      '(817',
      '(81',
      '(8',
      '',
    ]);
  });

  it('leaves a finished number in the shape the boxes check for and Save cell stores', () => {
    const done = formatPhoneTyping('8175550142');
    expect(PHONE_TYPED_RE.test(done)).toBe(true);
    expect(new RegExp(`^${PHONE_TYPED_PATTERN}$`).test(done)).toBe(true);
    expect(PHONE_TYPED_RE.test(formatPhoneTyping('817555014'))).toBe(false);
    expect(PHONE_TYPED_RE.test(PHONE_PLACEHOLDER)).toBe(true);
    expect(checkCell(done, new Set())).toEqual({ ok: true, phone: '+18175550142' });
  });
});

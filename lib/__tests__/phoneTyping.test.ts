import { describe, expect, it } from 'vitest';
import { formatPhoneTyping } from '../phoneTyping';
import { checkCell } from '../userPhone';

describe('formatPhoneTyping', () => {
  it('groups the digits as they arrive, one more each keystroke', () => {
    const typed = ['8', '81', '817', '8175', '81755', '817555', '8175550', '81755501', '817555014', '8175550142'];
    expect(typed.map(formatPhoneTyping)).toEqual([
      '8',
      '81',
      '817',
      '817-5',
      '817-55',
      '817-555',
      '817-555-0',
      '817-555-01',
      '817-555-014',
      '817-555-0142',
    ]);
  });

  it('reads a pasted number in any common shape as the same number', () => {
    const pasted = ['(817) 555-0142', '817.555.0142', '+1 817 555 0142', '1-817-555-0142', ' 8175550142 '];
    expect(pasted.map(formatPhoneTyping)).toEqual(pasted.map(() => '817-555-0142'));
  });

  it('drops what cannot be part of a ten-digit number', () => {
    expect([formatPhoneTyping('817-555-0142 ext 9'), formatPhoneTyping('abc'), formatPhoneTyping(null)]).toEqual([
      '817-555-0142',
      '',
      '',
    ]);
  });

  it('lets a dash be backspaced: the dash goes with the digit after it', () => {
    expect([formatPhoneTyping('817-'), formatPhoneTyping('817-555-')]).toEqual(['817', '817-555']);
  });

  it('leaves a finished number in a shape Save cell stores', () => {
    expect(checkCell(formatPhoneTyping('(817) 555-0142'), new Set())).toEqual({ ok: true, phone: '+18175550142' });
  });
});

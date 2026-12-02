import { describe, expect, it } from 'vitest';
import { checkInvite } from '../userInvite';

const OURS = new Set(['+19409053090']);
const typed = (over: Record<string, unknown> = {}) => ({
  name: ' Lindsey Park ',
  email: 'lindsey@example.com',
  role: 'staff',
  phone: '',
  ...over,
});

describe('checkInvite', () => {
  it('takes an invite with no cell, as before', () => {
    expect(checkInvite(typed(), OURS)).toEqual({
      ok: true,
      invite: { name: 'Lindsey Park', email: 'lindsey@example.com', role: 'staff', phone: null },
    });
  });

  it('keeps a cell typed on the invite, stored the way Save cell stores it', () => {
    expect(checkInvite(typed({ phone: '(817) 555-0142', role: 'admin' }), OURS)).toEqual({
      ok: true,
      invite: { name: 'Lindsey Park', email: 'lindsey@example.com', role: 'admin', phone: '+18175550142' },
    });
  });

  it('refuses the whole invite over a cell that cannot be stored', () => {
    expect([
      checkInvite(typed({ phone: '555-0142' }), OURS),
      checkInvite(typed({ phone: '940-905-3090' }), OURS),
    ]).toEqual([
      { ok: false, error: 'That is not a ten-digit US number.' },
      { ok: false, error: "That is one of the school's own lines. Enter the person's cell." },
    ]);
  });

  it('still refuses a missing name or a bad email', () => {
    expect([
      checkInvite(typed({ name: '  ' }), OURS),
      checkInvite(typed({ email: 'lindsey' }), OURS),
      checkInvite(typed({ role: 'owner' }), OURS).ok,
    ]).toEqual([{ ok: false, error: 'Name is required' }, { ok: false, error: 'Invalid email' }, false]);
  });
});

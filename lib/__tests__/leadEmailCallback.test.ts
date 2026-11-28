import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Lead } from '@/lib/db/schema';

const send = vi.fn(async (_mail: { html: string }) => ({ error: null }));
vi.mock('resend', () => ({
  Resend: class {
    emails = { send };
  },
}));

import { sendAdminNotification } from '../email';

const lead = {
  id: 'lead-1',
  name: 'Saksham Gupta',
  email: 'saksham@example.com',
  phone: '817-555-0142',
  flightInterest: 'discovery',
  preferredContact: 'phone',
  message: 'Saturday?',
  attribution: null,
  contactToken: 'tok-123',
  createdAt: new Date('2026-11-26T19:45:00Z'),
} as unknown as Lead;
const mark = { id: 'user-mark', name: 'Mark King', email: 'mark@example.com' };
const html = () => send.mock.calls[0][0].html;
const OWN_PHONE_BUTTON = '<a href="tel:+18175550142" style="display:inline-block;background:#0c2340;';

beforeEach(() => {
  send.mockClear();
  process.env.RESEND_API_KEY = 'test';
  delete process.env.VOICE_CALLBACK;
});
afterEach(() => {
  delete process.env.VOICE_CALLBACK;
});

// Jim 2026-11-27: "if they click the telephone number on the email, it's not
// going to have that transcript, is it?"
describe('the call button on the lead email', () => {
  it('switched off: the email is the one it was, a button that dials from the person\'s own phone', async () => {
    await sendAdminNotification(lead, { owner: mark });
    expect(html()).toContain(OWN_PHONE_BUTTON);
    expect(html()).not.toContain('/call-back');
    expect(html()).not.toContain('through the GoFlyTexas line');
  });

  it('switched on: the button goes through our line, and their own phone is still offered', async () => {
    process.env.VOICE_CALLBACK = 'on';
    await sendAdminNotification(lead, { owner: mark });
    expect(html()).toContain('/call-back?token=tok-123');
    expect(html()).toContain('Call through the GoFlyTexas line');
    expect(html()).toContain('href="tel:+18175550142"');
    expect(html()).not.toContain(OWN_PHONE_BUTTON);
  });

  it('switched on, but the lead went to the shared inbox: nobody\'s cell to ring, so the old button', async () => {
    process.env.VOICE_CALLBACK = 'on';
    await sendAdminNotification(lead, {});
    expect(html()).toContain(OWN_PHONE_BUTTON);
    expect(html()).not.toContain('/call-back');
  });

  it('switched on, no phone on the lead: no call button at all', async () => {
    process.env.VOICE_CALLBACK = 'on';
    await sendAdminNotification({ ...lead, phone: null } as Lead, { owner: mark });
    expect(html()).not.toContain('/call-back');
    expect(html()).not.toContain('href="tel:+1');
  });
});

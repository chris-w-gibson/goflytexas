import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db', () => ({ db: {} }));
vi.mock('../db', () => ({ db: {} }));

import { LEAD_TEXT_BODY, leadTextOn, leadTextPlan, sendText } from '../leadText';

// Jim 2026-12-01, item 10: "send the users a text notifying them they have an
// email lead in their inbox". Mark 11/27: no lead details in it.
const ON = { LEAD_TEXT: 'on', VOICE_TWILIO_NUMBER: '+18175550100', VOICE_PUBLISHED_NUMBER: '940-905-3090' };

describe('leadTextPlan', () => {
  it('is off unless it is switched on', () => {
    expect(leadTextOn({})).toBe(false);
    expect(leadTextPlan('817-555-0142', { ...ON, LEAD_TEXT: undefined })).toEqual({ send: false, why: 'off' });
  });

  it("texts the person's cell from our number, saying only that a lead is in their email", () => {
    expect(leadTextPlan('817-555-0142', ON)).toEqual({
      send: true,
      to: '+18175550142',
      from: '+18175550100',
      body: LEAD_TEXT_BODY,
    });
    expect(LEAD_TEXT_BODY).toBe('GoFlyTexas: you have a new lead in your email. Reply STOP to stop these texts.');
  });

  it('sends from the number named for texts when there is one', () => {
    expect(leadTextPlan('817-555-0142', { ...ON, LEAD_TEXT_FROM: '(682) 555-0199' })).toMatchObject({ from: '+16825550199' });
  });

  it('sends nothing to a person with no cell, or to one of our own lines', () => {
    expect([leadTextPlan(null, ON), leadTextPlan('', ON), leadTextPlan('940-905-3090', ON)]).toEqual([
      { send: false, why: 'no-cell' },
      { send: false, why: 'no-cell' },
      { send: false, why: 'no-cell' },
    ]);
  });

  it('sends nothing when we have no number to send from', () => {
    expect(leadTextPlan('817-555-0142', { LEAD_TEXT: 'on' })).toEqual({ send: false, why: 'no-sender' });
  });
});

describe('sendText', () => {
  const env = { TWILIO_ACCOUNT_SID: 'AC123', TWILIO_AUTH_TOKEN: 'secret' };
  const message = { to: '+18175550142', from: '+18175550100', body: LEAD_TEXT_BODY };

  it('posts one message to Twilio with the three fields', async () => {
    const fetchImpl = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => new Response('{}', { status: 201 }));
    await sendText(message, env, fetchImpl as unknown as typeof fetch);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://api.twilio.com/2010-04-01/Accounts/AC123/Messages.json');
    expect(Object.fromEntries(new URLSearchParams(String(init?.body)))).toEqual({
      To: '+18175550142',
      From: '+18175550100',
      Body: LEAD_TEXT_BODY,
    });
  });

  it("fails with Twilio's own reason when the text is refused", async () => {
    const fetchImpl = vi.fn(async () => new Response('{"code":30034,"message":"unregistered"}', { status: 400 }));
    await expect(sendText(message, env, fetchImpl as unknown as typeof fetch)).rejects.toThrow('twilio Messages 400: {"code":30034');
  });

  it('refuses to try with no account', async () => {
    await expect(sendText(message, {})).rejects.toThrow('twilio is not set up');
  });
});

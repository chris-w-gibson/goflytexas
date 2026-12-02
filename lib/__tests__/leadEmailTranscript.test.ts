import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Lead } from '@/lib/db/schema';

const send = vi.fn(async (_mail: { html: string }) => ({ error: null }));
vi.mock('resend', () => ({
  Resend: class {
    emails = { send };
  },
}));

import {
  EMAIL_TRANSCRIPT_MAX_CHARS,
  REACHED_OUT_DONE_STYLE,
  REACHED_OUT_OPEN_STYLE,
  sendAdminNotification,
  transcriptHtml,
  type CallEmailContext,
} from '../email';

const lead = {
  id: 'lead-1',
  name: 'Dana Whitfield',
  email: null,
  phone: '817-555-0142',
  flightInterest: 'discovery',
  preferredContact: 'phone',
  message: null,
  attribution: null,
  contactToken: 'tok-123',
  createdAt: new Date('2026-12-01T19:45:00Z'),
} as unknown as Lead;
const mark = { id: 'user-mark', name: 'Mark King', email: 'mark@example.com' };
const SUMMARY = 'Dana asked about a discovery flight for her son.';
const call: CallEmailContext = {
  id: 'call-1',
  durationSec: 95,
  fromNumber: '+18175550142',
  summary: SUMMARY,
  recordingUrl: null,
  repeat: false,
  answeredBy: 'ai',
  transcript: [
    { role: 'assistant', text: 'Thanks for calling GoFlyTexas.' },
    { role: 'user', text: 'Hi, is a discovery flight OK for a 14 year old? <he is tall>' },
    { role: 'assistant', text: '   ' },
    { role: 'assistant', text: 'Yes. He flies the plane with an instructor beside him.' },
  ],
};
const html = () => send.mock.calls[0][0].html;
const CALL_URL = 'https://goflytexas.com/admin/calls?focus=call-1';

beforeEach(() => {
  send.mockClear();
  process.env.RESEND_API_KEY = 'test';
});

// Jim 2026-12-01: "Email the lead to include the transcript from the AI
// conversation with perhaps a summary followed by full transcript… having it in
// the email is more likely to be used."
describe('the conversation on a phone lead email', () => {
  it('prints every line that was said, in order, under the summary', async () => {
    await sendAdminNotification(lead, { owner: mark, call });
    const body = html();
    const at = (needle: string) => body.indexOf(needle);
    const order = [
      at(SUMMARY),
      at('Full conversation'),
      at('Assistant:</strong> Thanks for calling GoFlyTexas.'),
      at('Caller:</strong> Hi, is a discovery flight OK for a 14 year old? &lt;he is tall&gt;'),
      at('Assistant:</strong> Yes. He flies the plane with an instructor beside him.'),
    ];
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(body.match(/:<\/strong>/g)).toHaveLength(3);
  });

  it('names the person who answered on a call a person took', () => {
    const block = transcriptHtml([{ role: 'assistant', text: 'GoFlyTexas, this is Mark.' }], 'Mark King', CALL_URL);
    expect(block).toContain('Mark King:</strong> GoFlyTexas, this is Mark.');
  });

  it('adds nothing when nothing was said, and nothing to a website lead', async () => {
    expect(transcriptHtml([], 'Assistant', CALL_URL)).toBe('');
    expect(transcriptHtml(undefined, 'Assistant', CALL_URL)).toBe('');
    await sendAdminNotification(lead, { owner: mark });
    expect(html()).not.toContain('Full conversation');
  });

  it('stops a very long call at the limit and links to the rest', () => {
    const line = 'word '.repeat(2000).trim(); // 9,999 characters
    const turns = Array.from({ length: 5 }, (_, i) => ({ role: i % 2 ? ('user' as const) : ('assistant' as const), text: line }));
    const block = transcriptHtml(turns, 'Assistant', CALL_URL);
    expect(Math.floor(EMAIL_TRANSCRIPT_MAX_CHARS / line.length)).toBe(3);
    expect(block.match(/:<\/strong>/g)).toHaveLength(3);
    expect(block).toContain(`<a href="${CALL_URL}"`);
    expect(block).toContain('Read the rest on the call page');
  });
});

// Jim 2026-12-01: the button "should be outlined in blue and then become a solid
// green once clicked"; on a call somebody took, "already checked off in full
// green with the blue outline".
describe("the I've reached out button on the lead email", () => {
  const ACK = 'href="https://goflytexas.com/ack?token=tok-123"';

  it('is outlined in blue on a lead nobody has reached yet', async () => {
    await sendAdminNotification(lead, { owner: mark, call });
    expect(html()).toContain(`<a ${ACK} style="${REACHED_OUT_OPEN_STYLE}">I've reached out</a>`);
    expect(html()).not.toContain(REACHED_OUT_DONE_STYLE);
  });

  it('is solid green inside the blue outline on a call the person took', async () => {
    await sendAdminNotification(lead, { owner: mark, call: { ...call, putThroughTo: 'Mark King' } });
    expect(html()).toContain(`<a ${ACK} style="${REACHED_OUT_DONE_STYLE}">&#10003; Reached out</a>`);
    expect(html()).not.toContain(REACHED_OUT_OPEN_STYLE);
  });

  it('keeps the two looks apart: white with blue, and green with the same blue outline', () => {
    expect(REACHED_OUT_OPEN_STYLE).toContain('background:#ffffff;color:#1d4ed8;border:2px solid #1d4ed8');
    expect(REACHED_OUT_DONE_STYLE).toContain('background:#15803d;color:#ffffff;border:2px solid #1d4ed8');
  });
});

// Jim 2026-12-01: "those should be sent out as a soft lead on a separate
// rotation letting the user know its a soft lead, transcript summary followed
// by full transcript."
describe('a soft lead email', () => {
  it('says it is a soft lead in the subject and the body, and still carries the conversation', async () => {
    await sendAdminNotification(lead, { owner: mark, call: { ...call, soft: true } });
    const mail = send.mock.calls[0][0] as unknown as { subject: string; html: string };
    expect(mail.subject).toBe('Soft lead · Dana Whitfield · 817-555-0142 · Discovery Flight · to Mark');
    expect(mail.html).toContain('Soft lead &mdash; got their answers from the assistant, asked not to be called back');
    expect(mail.html).toContain('did not use your turn for a regular lead');
    expect(mail.html).toContain('Full conversation');
  });

  it('an ordinary missed call says nothing about soft leads', async () => {
    await sendAdminNotification(lead, { owner: mark, call });
    const mail = send.mock.calls[0][0] as unknown as { subject: string; html: string };
    expect(mail.subject.startsWith('Missed call · ')).toBe(true);
    expect(mail.html).not.toContain('Soft lead');
  });
});

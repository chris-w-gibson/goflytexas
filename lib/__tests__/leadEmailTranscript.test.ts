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
  QUICK_ANSWERS,
  REACHED_OUT_DONE_STYLE,
  REACHED_OUT_NOTE,
  REACHED_OUT_OPEN_STYLE,
  followUpReminderHtml,
  sendAdminNotification,
  sendFollowUpReminder,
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
    await sendAdminNotification(lead, { owner: mark, call: { ...call, soft: true, callbackWanted: false } });
    const mail = send.mock.calls[0][0] as unknown as { subject: string; html: string };
    expect(mail.subject).toBe('Soft lead · Dana Whitfield · (817) 555-0142 · Discovery Flight · to Mark');
    expect(mail.html).toContain('Soft lead &mdash; got their answers from the assistant, no call back asked for');
    expect(mail.html).toContain('they did not ask for a call. It is from the soft-lead list and did not use your turn for a regular lead');
    expect(mail.html).toContain('Full conversation');
  });

  // 2026-12-11: every call the assistant handles is a soft lead, so the email has to say
  // when the caller is waiting on a call.
  it('says so when the caller wants a call back', async () => {
    await sendAdminNotification(lead, { owner: mark, call: { ...call, soft: true, callbackWanted: true } });
    const mail = send.mock.calls[0][0] as unknown as { subject: string; html: string };
    expect(mail.subject).toBe('Soft lead, wants a call back · Dana Whitfield · (817) 555-0142 · Discovery Flight · to Mark');
    expect(mail.html).toContain('Soft lead &mdash; the assistant took the call, they want a call back');
    expect(mail.html).toContain('they would like a call back. It is from the soft-lead list');
    expect(mail.html).not.toContain('did not ask for a call');
  });

  it('claims neither when the call was not read', async () => {
    await sendAdminNotification(lead, { owner: mark, call: { ...call, soft: true, callbackWanted: null } });
    const mail = send.mock.calls[0][0] as unknown as { subject: string; html: string };
    expect(mail.subject.startsWith('Soft lead · ')).toBe(true);
    expect(mail.html).toContain('Soft lead &mdash; the assistant took the call');
    expect(mail.html).not.toMatch(/did not ask for a call|would like a call back/);
  });

  it('a phone lead that is not soft says nothing about soft leads, and nothing about a missed call', async () => {
    await sendAdminNotification(lead, { owner: mark, call });
    const mail = send.mock.calls[0][0] as unknown as { subject: string; html: string };
    expect(mail.subject.startsWith('Call back · ')).toBe(true);
    expect(mail.html).not.toContain('Soft lead');
    expect(mail.html).toContain('Phone lead &mdash; the assistant answered, wants a call back');
    expect(`${mail.subject} ${mail.html}`).not.toMatch(/missed call/i);
  });
});

// Jim 2026-12-02, tweak 1: "probably can remove the link to full conversation
// since it is now shown in email below", and the note under the button "might be
// simpler to just explain once you click this… it turns the box green and
// records it on the lead within the dashboard".
describe('the lead email after the 12/2 tweaks', () => {
  it('has no transcript link when the conversation is in the email', async () => {
    await sendAdminNotification(lead, { owner: mark, call });
    expect(html()).toContain('Full conversation');
    expect(html()).not.toContain('Read the transcript');
  });

  it('keeps the recording link, and keeps the transcript link when there is no conversation to print', async () => {
    await sendAdminNotification(lead, { owner: mark, call: { ...call, recordingUrl: 'https://example.com/rec.mp3' } });
    expect(html()).toContain('Listen to the recording');
    expect(html()).not.toContain('Read the transcript');
    send.mockClear();
    await sendAdminNotification(lead, { owner: mark, call: { ...call, transcript: [] } });
    expect(html()).toContain(`<a href="${CALL_URL}" style="color:#0c2340;font-weight:600;">Read the transcript</a>`);
  });

  it('says in one line what the button does, with no link to sign in', async () => {
    await sendAdminNotification(lead, { owner: mark, call });
    expect(html()).toContain(REACHED_OUT_NOTE);
    expect(REACHED_OUT_NOTE).toContain('turns the box green and records it on the lead in the dashboard');
    expect(html()).not.toContain('Tap it once you have. It asks');
    expect(html()).not.toContain('/admin/leads/lead-1');
  });

  it('prints the caller ID and the call button in the one phone shape', async () => {
    await sendAdminNotification(lead, { owner: mark, call });
    expect(html()).toContain('Caller ID</td><td>(817) 555-0142</td>');
    expect(html()).toContain('Call (817) 555-0142</a>');
    expect(html()).toContain('href="tel:+18175550142"');
    expect(html()).not.toContain('+18175550142</td>');
  });

  // Tweak 3: "make a line item showing what they chose as their interest".
  it('gives the interest its own line, first in the details', async () => {
    await sendAdminNotification(lead, { owner: mark, call });
    const body = html();
    expect(body).toContain('Interested in</td><td><strong>Discovery Flight</strong></td>');
    expect(body.indexOf('Interested in</td>')).toBeLessThan(body.indexOf('Call length</td>'));
    send.mockClear();
    await sendAdminNotification(lead, { owner: mark });
    expect(html()).toContain('Interested in</td><td><strong>Discovery Flight</strong></td>');
  });

  // Tweak 3: "captured in the email". An email cannot hold boxes to type in, so
  // each answer is a link that opens the page with that box ticked.
  it('offers the answers as links that open the page with that answer ticked', async () => {
    await sendAdminNotification(lead, { owner: mark, call });
    const body = html();
    for (const a of QUICK_ANSWERS) {
      expect(body).toContain(`href="https://goflytexas.com/ack?token=tok-123&amp;did=${a.id}"`);
      expect(body).toContain(`>${a.label}</a>`);
    }
    expect(body.indexOf('After you reach out, tap what happened:')).toBeLessThan(body.indexOf("I've reached out</a>"));
    expect(body.indexOf("I've reached out</a>")).toBeLessThan(body.indexOf('Full conversation'));
  });

  it('offers no quick answers on a call a person already took or answered', async () => {
    await sendAdminNotification(lead, { owner: mark, call: { ...call, putThroughTo: 'Mark King' } });
    expect(html()).not.toContain('tap what happened');
    send.mockClear();
    await sendAdminNotification(lead, { owner: mark, call: { ...call, answeredBy: 'human', answeredByName: 'Mark King' } });
    expect(html()).not.toContain('tap what happened');
  });
});

// Jim 2026-12-02: "a follow up tool… just like the iPhone follow up".
describe('the follow-up reminder email', () => {
  const when = 'Thu, Dec 3, 2:00 PM';

  it('goes to the person who holds the lead and to nobody else', async () => {
    await sendFollowUpReminder(lead, { when, owner: mark, setBy: 'Mark King', lastNote: null });
    const mail = send.mock.calls[0][0] as unknown as { to: string | string[]; cc?: unknown; subject: string };
    expect([mail.to].flat()).toEqual(['mark@example.com']);
    expect(mail.cc).toBeUndefined();
    expect(mail.subject).toBe('Follow up · Dana Whitfield · (817) 555-0142 · Thu, Dec 3, 2:00 PM · to Mark');
  });

  it('goes to the shared inbox when nobody holds the lead', async () => {
    process.env.ADMIN_EMAIL = 'shared@example.com';
    await sendFollowUpReminder(lead, { when, owner: null });
    const mail = send.mock.calls[0][0] as unknown as { to: string | string[]; subject: string };
    expect([mail.to].flat()).toContain('shared@example.com');
    expect(mail.subject.endsWith('Thu, Dec 3, 2:00 PM')).toBe(true);
    delete process.env.ADMIN_EMAIL;
  });

  it('says when, what they wanted and where it stood, and carries the same button', () => {
    const body = followUpReminderHtml(lead, {
      when,
      setBy: 'Mark King',
      ownerName: 'Mark King',
      lastNote: { authorName: 'Mark King', body: 'Left off: wants to ask his wife <first>\nNext step: call back' },
    });
    expect(body).toContain('Follow-up reminder');
    expect(body).toContain('Follow up</td><td><strong>Thu, Dec 3, 2:00 PM</strong> CT</td>');
    expect(body).toContain('Interested in</td><td><strong>Discovery Flight</strong></td>');
    expect(body).toContain('Left off: wants to ask his wife &lt;first&gt;');
    expect(body).toContain('Reminder set by</td><td>Mark King</td>');
    expect(body).toContain('Call (817) 555-0142</a>');
    expect(body).toContain(`<a href="https://goflytexas.com/ack?token=tok-123" style="${REACHED_OUT_OPEN_STYLE}">I've reached out</a>`);
    expect(body).toContain('did=voicemail');
  });

  it('leaves out the lines it has nothing for', () => {
    const body = followUpReminderHtml(lead, { when });
    expect(body).not.toContain('Where it stood');
    expect(body).not.toContain('Reminder set by');
    expect(body).not.toContain('Went to');
  });
});

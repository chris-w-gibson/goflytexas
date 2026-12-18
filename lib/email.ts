import { Resend } from 'resend';
import { attributionLabel as sharedAttributionLabel } from '@/lib/attribution';
import type { Lead } from './db/schema';
import { formatCallDuration, parseEmailList } from './followup';
import { flightInterestLabel } from '@/lib/constants';
import { leadRecipients, type LeadOwner } from './rotation';
import { callbackOn } from './voice/callback';
import { showPhone } from './voice/phone';
import { replyNoticeRecipients } from './suggestions/rules';

const FROM_DEFAULT = 'GoFlyTexas <info@goflytexas.com>';
const ADMIN_DEFAULT = 'info@goflytexas.com';
const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://goflytexas.com';

let _resend: Resend | null = null;
function getResend(): Resend {
  if (!_resend) {
    if (!process.env.RESEND_API_KEY) {
      throw new Error('RESEND_API_KEY is not set');
    }
    _resend = new Resend(process.env.RESEND_API_KEY);
  }
  return _resend;
}

function interestLabel(key: string | null | undefined): string {
  return flightInterestLabel(key);
}

/** RFC 8058 headers so mail clients offer a native unsubscribe. */
function unsubHeaders(token: string): Record<string, string> {
  return {
    'List-Unsubscribe': `<${SITE_URL}/api/unsubscribe?token=${token}>, <${SITE_URL}/unsubscribe?token=${token}>`,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  };
}

function unsubLink(token: string): string {
  return `${SITE_URL}/unsubscribe?token=${token}`;
}

function fromAddress(): string {
  return process.env.EMAIL_FROM ?? FROM_DEFAULT;
}

function adminAddress(): string {
  return process.env.ADMIN_EMAIL ?? ADMIN_DEFAULT;
}

const PHONE_HTML = `<a href="tel:+19409053090" style="color:#0c2340;"><strong>(940) 905-3090</strong></a>`;
const FOOTER_HTML = `
      <hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0;" />
      <p style="font-size:13px;color:#6b7280;">Aero Valley Airport (52F) · 104 Boeing Way · Roanoke, TX 76262</p>`;

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}

function wrap(inner: string): string {
  return `<div style="font-family:-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;max-width:600px;margin:auto;color:#1f2937;line-height:1.5;">${inner}</div>`;
}

/**
 * Instant acknowledgement to the prospect. Jim's rule (8/27): people talk to
 * three other schools if they don't hear back fast, so this promises a quick
 * human follow-up and gives them a way to skip the wait.
 */
export async function sendAutoReply(lead: Lead): Promise<void> {
  if (!lead.email) throw new Error('sendAutoReply: lead has no email');
  const wantsCall = lead.preferredContact === 'phone' && !!lead.phone;
  const interest = interestLabel(lead.flightInterest);
  const isDiscovery = /discovery/i.test(lead.flightInterest ?? '');
  const html = wrap(`
      <h2 style="color:#0c2340;">Got it, ${escape(firstName(lead.name))} &mdash; we're on it.</h2>
      <p>Thanks for reaching out about <strong>${escape(interest)}</strong>.
      ${
        wantsCall
          ? `One of our instructors will <strong>call you at ${escape(showPhone(lead.phone))}</strong> shortly &mdash; usually within the hour during the day.`
          : `One of our instructors will <strong>reply to this email</strong> shortly &mdash; usually within the hour during the day.`
      }</p>
      <p>Don't want to wait? Call us now at ${PHONE_HTML}. Open daily 8a&ndash;5p, flights by appointment 24/7.</p>
      ${
        isDiscovery
          ? `<p>Quick preview of what you booked: a <strong>discovery flight</strong> is one hour in the left seat of a Cessna 172 with a certified instructor beside you. You'll taxi, take off and fly the airplane yourself &mdash; no experience needed. We confirm the day and time by phone.</p>`
          : `<p>Not sure where to start? The easiest first step is a <strong>discovery flight</strong> &mdash; one hour flying a Cessna 172 yourself with an instructor beside you. Just reply "discovery flight" and we'll set it up.</p>`
      }
      <p>Blue skies,<br/>The GoFlyTexas team</p>
      ${FOOTER_HTML}
      <p style="font-size:11px;color:#9ca3af;">Don't want emails from us? <a href="${unsubLink(lead.unsubscribeToken)}" style="color:#9ca3af;">Unsubscribe</a>.</p>
  `);
  const { error } = await getResend().emails.send({
    from: fromAddress(),
    to: lead.email,
    headers: unsubHeaders(lead.unsubscribeToken),
    subject: wantsCall
      ? `Got it, ${firstName(lead.name)} — GoFlyTexas will call you shortly`
      : `Got your message, ${firstName(lead.name)} — here's what happens next`,
    html,
    replyTo: adminAddress(),
  });
  throwIfError(error);
}

function attributionLabel(attr: unknown): string | null {
  const label = sharedAttributionLabel(
    attr && typeof attr === 'object' && !Array.isArray(attr) ? (attr as Record<string, string>) : null,
  );
  return label === 'Unknown' ? null : label;
}

/** Extra context when the lead came from a phone call (AI- or human-answered). */
export type CallEmailContext = {
  id: string;
  durationSec: number | null;
  fromNumber: string | null;
  summary: string | null;
  recordingUrl: string | null;
  /** Same caller within 24 h — appended to an existing lead. */
  repeat: boolean;
  answeredBy: 'ai' | 'human';
  answeredByName?: string | null;
  followUps?: string[];
  booking?: string | null;
  /** The caller asked for a person and this team member took the call from the assistant. */
  putThroughTo?: string | null;
  /** People whose cell was rung for this caller and who did not take it. */
  rangNoAnswer?: string[];
  /** A call the assistant handled, from the soft-lead list (Jim 2026-12-01, widened 12-11). */
  soft?: boolean;
  /** On a soft lead: the caller wants a call back (true), does not (false), or the call was not read (null). */
  callbackWanted?: boolean | null;
  /** What was said, in order, printed whole under the summary (Jim 2026-12-01). */
  transcript?: { role: 'user' | 'assistant'; text: string }[];
};

/**
 * The "I've reached out" button (Jim 2026-12-01): outlined in blue until it has
 * been done, solid green inside the blue outline once it has. A sent email
 * cannot repaint itself, so the green state is on the page the button opens
 * and on an email for a call the person already took.
 */
export const REACHED_OUT_OPEN_STYLE =
  'display:inline-block;background:#ffffff;color:#1d4ed8;border:2px solid #1d4ed8;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:700;';
export const REACHED_OUT_DONE_STYLE =
  'display:inline-block;background:#15803d;color:#ffffff;border:2px solid #1d4ed8;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:700;';

/** Past this many characters the email stops and points at the call page: Gmail clips a message near 100 KB. */
export const EMAIL_TRANSCRIPT_MAX_CHARS = 30_000;

/**
 * The whole conversation for the lead email. Jim 2026-12-01: "having it in the
 * email is more likely to be used" than a link. Empty when nothing was said.
 * `label` names our side: "Assistant", or the person who answered.
 */
export function transcriptHtml(
  turns: { role: 'user' | 'assistant'; text: string }[] | undefined,
  label: string,
  callUrl: string,
): string {
  const said = (turns ?? []).filter((t) => t.text.trim());
  if (said.length === 0) return '';
  const lines: string[] = [];
  let used = 0;
  let cut = false;
  for (const t of said) {
    const text = t.text.trim();
    if (used + text.length > EMAIL_TRANSCRIPT_MAX_CHARS) {
      cut = true;
      break;
    }
    used += text.length;
    const who = t.role === 'user' ? 'Caller' : label;
    lines.push(
      `<p style="margin:0 0 8px;font-size:14px;line-height:1.45;"><strong style="color:${t.role === 'user' ? '#0c2340' : '#6b7280'};">${escape(who)}:</strong> ${escape(text)}</p>`,
    );
  }
  return `<div style="margin:24px 0 0;padding-top:16px;border-top:1px solid #e5e7eb;">
        <p style="margin:0 0 10px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#6b7280;font-weight:700;">Full conversation</p>
        ${lines.join('\n        ')}
        ${cut ? `<p style="margin:8px 0 0;font-size:13px;color:#6b7280;">The call ran long. <a href="${callUrl}" style="color:#0c2340;font-weight:600;">Read the rest on the call page</a>.</p>` : ''}
      </div>`;
}

/**
 * Under "I've reached out" (Jim 2026-12-02: "not sure exactly what that note is
 * saying… simpler to just explain once you click this it turns the box green and
 * records it on the lead within the dashboard"). A sent email cannot change, so
 * the green box is on the page the button opens; the line says so in one breath.
 */
export const REACHED_OUT_NOTE =
  'Tap it once you have reached out. It opens a short page, no sign-in. Saving it turns the box green and records it on the lead in the dashboard.';
export const REACHED_OUT_TAKEN_NOTE =
  'You took this call. Tap the button to record where it left off on the lead in the dashboard. No sign-in.';

/** The answers a person can tap straight from the lead email. Ids are OUTCOME_OPTIONS ids. */
export const QUICK_ANSWERS = [
  { id: 'phone', label: 'Made contact' },
  { id: 'voicemail', label: 'Left a voicemail' },
  { id: 'text', label: 'Sent a text' },
  { id: 'email', label: 'Sent an email' },
] as const;

/**
 * Jim 2026-12-02: "it would be amazing if the collection of this information was
 * somehow captured in the email". An email cannot hold boxes to type in (Gmail
 * and Outlook drop them), so each answer is a link that opens the page with that
 * box already ticked. Links only show the form; nothing is recorded until Save,
 * so a mail scanner that opens them records nothing.
 */
export function quickAnswersHtml(ackUrl: string): string {
  const link = (a: (typeof QUICK_ANSWERS)[number]) =>
    `<a href="${ackUrl}&amp;did=${a.id}" style="display:inline-block;margin:0 6px 6px 0;border:1px solid #cbd5e1;color:#0c2340;padding:8px 12px;border-radius:999px;text-decoration:none;font-weight:600;font-size:13px;">${a.label}</a>`;
  return `<p style="margin:20px 0 6px;font-size:13px;color:#374151;font-weight:600;">After you reach out, tap what happened:</p>
      <p style="margin:0;">${QUICK_ANSWERS.map(link).join('')}</p>`;
}

/** Under the details of a phone lead: the recording, and the transcript link only when the conversation is not in the email itself. */
function callLinksHtml(call: CallEmailContext, conversationShown: boolean): string {
  const links = [
    conversationShown
      ? ''
      : `<a href="${SITE_URL}/admin/calls?focus=${call.id}" style="color:#0c2340;font-weight:600;">Read the transcript</a>`,
    call.recordingUrl
      ? `<a href="${escape(call.recordingUrl)}" style="color:#0c2340;font-weight:600;">Listen to the recording</a>`
      : '',
  ].filter(Boolean);
  return links.length ? `<p style="margin:12px 0 0;font-size:14px;">${links.join(' &middot; ')}</p>` : '';
}

/**
 * How a soft lead reads, by whether the caller wants a call back. Every call the assistant
 * handles is a soft lead (2026-12-11), so the email has to say when a call is owed.
 */
export function softWords(call: Pick<CallEmailContext, 'callbackWanted'>): { subject: string; eyebrow: string; row: string } {
  if (call.callbackWanted === true) {
    return {
      subject: 'Soft lead, wants a call back',
      eyebrow: 'the assistant took the call, they want a call back',
      row: 'The assistant took this call and they would like a call back.',
    };
  }
  if (call.callbackWanted === false) {
    return {
      subject: 'Soft lead',
      eyebrow: 'got their answers from the assistant, no call back asked for',
      row: 'The assistant answered their questions and they did not ask for a call.',
    };
  }
  return {
    subject: 'Soft lead',
    eyebrow: 'the assistant took the call',
    row: 'The assistant took this call.',
  };
}

/** The line above the lead's name: how the call came in and who dealt with it. Already HTML-safe. */
export function callEyebrow(call: CallEmailContext): string {
  if (call.answeredBy === 'human') {
    return `Answered by ${escape(call.answeredByName ?? 'the team')} &mdash; notes filed automatically`;
  }
  if (call.putThroughTo) return `Phone lead &mdash; asked for a person, put through to ${escape(call.putThroughTo)}`;
  if (call.rangNoAnswer?.length) return 'Phone lead &mdash; asked for a person, nobody picked up';
  if (call.soft) return `Soft lead &mdash; ${softWords(call).eyebrow}`;
  return call.repeat ? 'Phone lead &mdash; called again, wants a call back' : 'Phone lead &mdash; the assistant answered, wants a call back';
}

/**
 * Owner alert. With `opts.owner` (the person the rotation gave the lead to) it
 * goes to them alone; without one it goes to ADMIN_EMAIL plus
 * LEAD_NOTIFY_EMAILS. Built to be acted
 * on from a phone: tap-to-call, tap-to-email, and a one-click "I've reached
 * out" button that stamps the first-response time (no login needed).
 * With `opts.call` it becomes the "Call back · the assistant answered" variant, or —
 * for a live-answered call — the calmer "Answered by Jim" notes variant with
 * no urgency banner and no ack button (the human already responded).
 */
export async function sendAdminNotification(
  lead: Lead,
  opts?: {
    call?: CallEmailContext;
    owner?: LeadOwner | null;
    /** A lead somebody typed in and gave to `owner` (Jim 2026-12-16): who typed it, null when unknown. */
    typedBy?: string | null;
    /**
     * A lead handed to `owner` on the lead sheet (Jim 2026-12-17): who handed it over. The
     * email is the lead email again, saying so, with the lead's last note as where it stands.
     */
    handedBy?: string | null;
    lastNote?: { authorName: string; body: string } | null;
  },
): Promise<void> {
  const call = opts?.call;
  const handed = opts?.handedBy !== undefined;
  const typed = !handed && opts?.typedBy !== undefined;
  const owner = opts?.owner ?? null;
  const human = call?.answeredBy === 'human';
  const staff = call?.answeredByName ?? 'the team';
  const interest = interestLabel(lead.flightInterest);
  const ackUrl = `${SITE_URL}/ack?token=${lead.contactToken}`;
  const adminUrl = `${SITE_URL}/admin/leads/${lead.id}`;
  const source = attributionLabel(lead.attribution);
  const phoneDigits = lead.phone ? lead.phone.replace(/\D/g, '') : '';
  // Jim 2026-11-27: the callback goes through our line so the customer sees
  // GoFlyTexas and the conversation lands on the lead. Only when the switch is
  // on and the lead went to a person (it is that person's cell we ring).
  const throughLine = callbackOn() && !!owner && !!lead.phone;
  const callBackUrl = `${SITE_URL}/call-back?token=${lead.contactToken}`;
  // Source-forward, no response-time nagging (Jim 2026-08-31: "my partner is
  // not going to like the idea he is being babysat") — the eyebrow says how
  // the lead came in, nothing more.
  const eyebrow = handed
    ? `Lead handed to you${opts?.handedBy ? ` by ${escape(opts.handedBy)}` : ''}`
    : call
      ? callEyebrow(call)
      : typed
        ? `Lead typed in${opts?.typedBy ? ` by ${escape(opts.typedBy)}` : ''} &mdash; given to you`
        : 'Website lead';
  const eyebrowColor = human || call?.putThroughTo ? '#0c2340' : call?.soft ? '#6b7280' : '#b91c1c';
  const followUps = call?.followUps ?? [];
  const conversation = call
    ? transcriptHtml(call.transcript, human ? staff : 'Assistant', `${SITE_URL}/admin/calls?focus=${call.id}`)
    : '';
  const html = wrap(`
      <p style="margin:0 0 4px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:${eyebrowColor};font-weight:700;">${eyebrow}</p>
      <h2 style="color:#0c2340;margin:0 0 12px;">${escape(lead.name)} &middot; ${escape(interest)}</h2>
      ${
        throughLine
          ? `<p style="margin:0 0 8px;"><a href="${callBackUrl}" style="display:inline-block;background:#0c2340;color:#fff;padding:12px 18px;border-radius:8px;text-decoration:none;font-weight:700;font-size:16px;">&#128222; Call through the GoFlyTexas line</a></p>
      <p style="margin:0 0 8px;font-size:12px;color:#6b7280;">We ring your cell, you press 1, and they see GoFlyTexas calling. The conversation is written on the lead. Or call from your own phone: <a href="tel:+1${phoneDigits}" style="color:#0c2340;font-weight:600;">${escape(showPhone(lead.phone))}</a></p>`
          : lead.phone
            ? `<p style="margin:0 0 8px;"><a href="tel:+1${phoneDigits}" style="display:inline-block;background:#0c2340;color:#fff;padding:12px 18px;border-radius:8px;text-decoration:none;font-weight:700;font-size:16px;">&#128222; Call ${escape(showPhone(lead.phone))}</a></p>`
            : ''
      }
      ${
        lead.email
          ? `<p style="margin:0 0 16px;"><a href="mailto:${escape(lead.email)}" style="display:inline-block;border:1px solid #0c2340;color:#0c2340;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:600;">&#9993; Email ${escape(lead.email)}</a></p>`
          : '<p style="margin:0 0 16px;font-size:13px;color:#6b7280;">No email given &mdash; phone only.</p>'
      }
      <table style="border-collapse:collapse;width:100%;font-size:14px;">
        <tr><td style="padding:4px 0;color:#6b7280;width:140px;">Interested in</td><td><strong>${escape(interest)}</strong></td></tr>
        ${
          call
            ? `<tr><td style="padding:4px 0;color:#6b7280;width:140px;">Call length</td><td>${escape(formatCallDuration(call.durationSec))}</td></tr>
        <tr><td style="padding:4px 0;color:#6b7280;">Caller ID</td><td>${escape(showPhone(call.fromNumber, 'withheld'))}</td></tr>
        ${call.summary ? `<tr><td style="padding:4px 0;color:#6b7280;vertical-align:top;">Summary</td><td style="white-space:pre-wrap;">${escape(call.summary)}</td></tr>` : ''}
        ${call.booking ? `<tr><td style="padding:4px 0;color:#6b7280;">Booked</td><td><strong>${escape(call.booking)}</strong></td></tr>` : ''}
        ${
          followUps.length
            ? `<tr><td style="padding:4px 0;color:#6b7280;vertical-align:top;">Follow-ups</td><td><ul style="margin:0;padding-left:18px;">${followUps.map((f) => `<li>${escape(f)}</li>`).join('')}</ul></td></tr>`
            : ''
        }`
            : `<tr><td style="padding:4px 0;color:#6b7280;width:140px;">Prefers</td><td>${escape(lead.preferredContact ?? 'email')}</td></tr>`
        }
        ${call?.rangNoAnswer?.length ? `<tr><td style="padding:4px 0;color:#6b7280;">Rang, no answer</td><td>${escape(call.rangNoAnswer.join(', '))}</td></tr>` : ''}
        ${owner ? `<tr><td style="padding:4px 0;color:#6b7280;">Went to</td><td><strong>${escape(owner.name)}</strong></td></tr>` : ''}
        ${call?.soft ? `<tr><td style="padding:4px 0;color:#6b7280;vertical-align:top;">Soft lead</td><td>${softWords(call).row} It is from the soft-lead list and did not use your turn for a regular lead.</td></tr>` : ''}
        <tr><td style="padding:4px 0;color:#6b7280;">Came from</td><td>${escape(source ?? 'Direct / organic')}</td></tr>
        ${handed && opts?.lastNote ? `<tr><td style="padding:4px 0;color:#6b7280;vertical-align:top;">Where it stands</td><td style="white-space:pre-wrap;">${escape(opts.lastNote.body)} <span style="color:#6b7280;">(${escape(opts.lastNote.authorName)})</span></td></tr>` : ''}
        <tr><td style="padding:4px 0;color:#6b7280;">${handed ? 'Came in' : call ? 'Call ended' : typed ? 'Typed in' : 'Submitted'}</td><td>${escape(new Date(lead.createdAt).toLocaleString('en-US', { timeZone: 'America/Chicago' }))} CT</td></tr>
        ${!call && lead.message ? `<tr><td style="padding:4px 0;color:#6b7280;vertical-align:top;">Message</td><td style="white-space:pre-wrap;">${escape(lead.message)}</td></tr>` : ''}
      </table>
      ${call ? callLinksHtml(call, conversation !== '') : ''}
      ${
        human
          ? `<p style="margin:20px 0 6px;font-size:14px;"><a href="${adminUrl}" style="display:inline-block;border:1px solid #0c2340;color:#0c2340;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:600;">Open the lead</a></p>
      <p style="margin:0;font-size:12px;color:#6b7280;">Already counted as answered. Add a note or change the status there.</p>`
          : call?.putThroughTo
            ? `<p style="margin:20px 0 6px;"><a href="${ackUrl}" style="${REACHED_OUT_DONE_STYLE}">&#10003; Reached out</a></p>
      <p style="margin:0;font-size:12px;color:#6b7280;">${REACHED_OUT_TAKEN_NOTE}</p>`
            : `${quickAnswersHtml(ackUrl)}
      <p style="margin:12px 0 6px;"><a href="${ackUrl}" style="${REACHED_OUT_OPEN_STYLE}">I've reached out</a></p>
      <p style="margin:0;font-size:12px;color:#6b7280;">${REACHED_OUT_NOTE}</p>`
      }
      ${conversation}
      ${FOOTER_HTML}
  `);
  const recipients = leadRecipients(owner, [
    adminAddress(),
    ...parseEmailList(process.env.LEAD_NOTIFY_EMAILS),
  ]);
  const contact = (lead.phone ? showPhone(lead.phone) : null) ?? lead.email ?? 'no contact';
  const forOwner = owner ? ` · to ${firstName(owner.name)}` : '';
  const subject = human
    ? `Call · ${lead.name} · ${contact} · ${interest} · answered by ${staff}`
    : call
      ? `${call.putThroughTo ? 'Call put through' : call.soft ? softWords(call).subject : 'Call back'} · ${lead.name} · ${contact} · ${interest}${forOwner}`
      : `${handed ? 'Lead handed to you' : 'New lead'} · ${lead.name} · ${contact} · ${interest}${forOwner}`;
  const { error } = await getResend().emails.send({
    from: fromAddress(),
    ...recipients,
    subject,
    html,
    ...(lead.email ? { replyTo: lead.email } : {}),
  });
  throwIfError(error);
}

/**
 * The follow-up reminder (Jim 2026-12-02: "can you call me back tomorrow
 * afternoon, next week, next month… just like the iPhone follow up"). Goes to
 * the person who holds the lead, or to the shared inbox when nobody does, a
 * little before the time that was set. It is the lead email again, cut down:
 * who, how to reach them, what they wanted, where it stood, and the same
 * "I've reached out" button, which is also where the next reminder is set.
 */
export function followUpReminderHtml(
  lead: Lead,
  opts: { when: string; setBy?: string | null; lastNote?: { authorName: string; body: string } | null; ownerName?: string | null },
): string {
  const ackUrl = `${SITE_URL}/ack?token=${lead.contactToken}`;
  const digits = lead.phone ? lead.phone.replace(/\D/g, '') : '';
  return wrap(`
      <p style="margin:0 0 4px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#b45309;font-weight:700;">Follow-up reminder</p>
      <h2 style="color:#0c2340;margin:0 0 12px;">${escape(lead.name)}</h2>
      ${
        lead.phone
          ? `<p style="margin:0 0 8px;"><a href="tel:+1${digits}" style="display:inline-block;background:#0c2340;color:#fff;padding:12px 18px;border-radius:8px;text-decoration:none;font-weight:700;font-size:16px;">&#128222; Call ${escape(showPhone(lead.phone))}</a></p>`
          : ''
      }
      ${
        lead.email
          ? `<p style="margin:0 0 16px;"><a href="mailto:${escape(lead.email)}" style="display:inline-block;border:1px solid #0c2340;color:#0c2340;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:600;">&#9993; Email ${escape(lead.email)}</a></p>`
          : ''
      }
      <table style="border-collapse:collapse;width:100%;font-size:14px;">
        <tr><td style="padding:4px 0;color:#6b7280;width:140px;">Follow up</td><td><strong>${escape(opts.when)}</strong> CT</td></tr>
        <tr><td style="padding:4px 0;color:#6b7280;">Interested in</td><td><strong>${escape(interestLabel(lead.flightInterest))}</strong></td></tr>
        ${opts.ownerName ? `<tr><td style="padding:4px 0;color:#6b7280;">Went to</td><td>${escape(opts.ownerName)}</td></tr>` : ''}
        ${opts.setBy ? `<tr><td style="padding:4px 0;color:#6b7280;">Reminder set by</td><td>${escape(opts.setBy)}</td></tr>` : ''}
        ${
          opts.lastNote
            ? `<tr><td style="padding:4px 0;color:#6b7280;vertical-align:top;">Where it stood</td><td style="white-space:pre-wrap;">${escape(opts.lastNote.body)}<br/><span style="color:#6b7280;font-size:12px;">${escape(opts.lastNote.authorName)}</span></td></tr>`
            : ''
        }
      </table>
      ${quickAnswersHtml(ackUrl)}
      <p style="margin:12px 0 6px;"><a href="${ackUrl}" style="${REACHED_OUT_OPEN_STYLE}">I've reached out</a></p>
      <p style="margin:0;font-size:12px;color:#6b7280;">${REACHED_OUT_NOTE} The next reminder is set on the same page.</p>
      ${FOOTER_HTML}
  `);
}

export async function sendFollowUpReminder(
  lead: Lead,
  opts: {
    when: string;
    owner?: LeadOwner | null;
    setBy?: string | null;
    lastNote?: { authorName: string; body: string } | null;
  },
): Promise<void> {
  const owner = opts.owner ?? null;
  const recipients = leadRecipients(owner, [adminAddress(), ...parseEmailList(process.env.LEAD_NOTIFY_EMAILS)]);
  const contact = (lead.phone ? showPhone(lead.phone) : null) ?? lead.email ?? 'no contact';
  const { error } = await getResend().emails.send({
    from: fromAddress(),
    ...recipients,
    subject: `Follow up · ${lead.name} · ${contact} · ${opts.when}${owner ? ` · to ${firstName(owner.name)}` : ''}`,
    html: followUpReminderHtml(lead, { when: opts.when, setBy: opts.setBy, lastNote: opts.lastNote, ownerName: owner?.name }),
    ...(lead.email ? { replyTo: lead.email } : {}),
  });
  throwIfError(error);
}

/**
 * Staggered follow-up drip, one distinct message per step (default day 7 / 14 /
 * 21). Copy per Jim (8/27): curiosity and low-friction next steps rather than a
 * weekly nag; step 3 is a graceful last touch that leaves the door open.
 */
export async function sendFollowup(lead: Lead, step: number): Promise<void> {
  if (!lead.email) throw new Error('sendFollowup: lead has no email');
  const name = escape(firstName(lead.name));
  const unsub = `<p style="font-size:11px;color:#9ca3af;">Don't want these check-ins? <a href="${unsubLink(lead.unsubscribeToken)}" style="color:#9ca3af;">Unsubscribe anytime</a>.</p>`;
  let subject: string;
  let body: string;

  if (step === 1) {
    subject = `Still curious about flying, ${firstName(lead.name)}?`;
    body = `
      <h2 style="color:#0c2340;">Still curious, ${name}?</h2>
      <p>You reached out to us about <strong>${escape(interestLabel(lead.flightInterest))}</strong> last week and we wanted to make sure a busy week didn't bury it.</p>
      <p>Here's the part most people don't expect: on a <strong>discovery flight</strong> you're not a passenger. You taxi, you take off, and you fly the Cessna 172 yourself for an hour with an instructor right beside you. No experience, no commitment, no paperwork beyond a signature.</p>
      <p>We're at Aero Valley (52F) in Roanoke and can fit you in most days &mdash; you pick the day and time. Just reply with a day that works, or call ${PHONE_HTML}.</p>
      <p>Blue skies,<br/>The GoFlyTexas team</p>`;
  } else if (step === 2) {
    subject = `The first hour changes people`;
    body = `
      <h2 style="color:#0c2340;">Every pilot at 52F started with one hour, ${name}.</h2>
      <p>Private pilots, instrument students, the instructors who teach here &mdash; all of them took that first flight not knowing if it was for them. Nobody comes back from it neutral.</p>
      <p>If something's holding you back, tell us honestly. Reply with one word &mdash; <em>cost</em>, <em>time</em>, <em>nerves</em>, <em>later</em> &mdash; and we'll give you a straight answer, not a pitch. (Cost is the usual one, and the block-time math is friendlier than most people expect.)</p>
      <p>Or skip the questions and just book the hour: call ${PHONE_HTML} or reply to this email.</p>
      <p>Blue skies,<br/>The GoFlyTexas team</p>`;
  } else {
    subject = `Last one from us, ${firstName(lead.name)}`;
    body = `
      <h2 style="color:#0c2340;">We'll stop here, ${name}.</h2>
      <p>This is the last check-in we'll send &mdash; nobody likes an inbox full of follow-ups. The door stays open as long as you like.</p>
      <p>When the timing's right, the fastest way in is a call to ${PHONE_HTML}, or a reply to this email. If later suits you better, reply with when you'd like us to reach back out to you, and we'll check in once, then.</p>
      <p>Thanks for looking us up. Blue skies,<br/>The GoFlyTexas team</p>`;
  }

  const { error } = await getResend().emails.send({
    from: fromAddress(),
    to: lead.email,
    headers: unsubHeaders(lead.unsubscribeToken),
    subject,
    html: wrap(`${body}${FOOTER_HTML}${unsub}`),
    replyTo: adminAddress(),
  });
  throwIfError(error);
}

export async function sendUserInvite(
  toEmail: string,
  toName: string,
  tempPassword: string,
): Promise<void> {
  const html = `
    <div style="font-family:-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;max-width:600px;margin:auto;color:#1f2937;">
      <h2 style="color:#0c2340;">You've been invited to GoFlyTexas Admin</h2>
      <p>Hi ${escape(toName)} — an account was created for you on the GoFlyTexas admin console.</p>
      <p>Your temporary password is below. You'll be asked to set a new one on first login.</p>
      <div style="background:#f1f5f9;border:1px solid #e2e8f0;border-radius:8px;padding:16px;margin:16px 0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:16px;letter-spacing:0.5px;">
        ${escape(tempPassword)}
      </div>
      <p>
        <a href="${SITE_URL}/login" style="display:inline-block;background:#0c2340;color:white;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600;">Sign in &rarr;</a>
      </p>
      <p style="font-size:13px;color:#6b7280;">Email: ${escape(toEmail)}</p>
      <p style="font-size:13px;color:#6b7280;">If you weren't expecting this, you can ignore the email.</p>
    </div>
  `;
  const { error } = await getResend().emails.send({
    from: fromAddress(),
    to: toEmail,
    subject: `You're invited to GoFlyTexas Admin`,
    html,
    replyTo: adminAddress(),
  });
  throwIfError(error);
}

export async function sendPasswordResetEmail(
  toEmail: string,
  toName: string,
  resetToken: string,
): Promise<void> {
  const link = `${SITE_URL}/login/reset?token=${resetToken}`;
  const html = `
    <div style="font-family:-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;max-width:600px;margin:auto;color:#1f2937;">
      <h2 style="color:#0c2340;">Reset your GoFlyTexas Admin password</h2>
      <p>Hi ${escape(toName)} — we got a request to reset the password for ${escape(toEmail)}.</p>
      <p>Click the button below to choose a new password. The link expires in <strong>1 hour</strong>.</p>
      <p>
        <a href="${link}" style="display:inline-block;background:#0c2340;color:white;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600;">Reset password &rarr;</a>
      </p>
      <p style="font-size:12px;color:#6b7280;word-break:break-all;">Or paste this link: ${link}</p>
      <p style="font-size:13px;color:#6b7280;">If you didn't request this, you can safely ignore this email.</p>
    </div>
  `;
  const { error } = await getResend().emails.send({
    from: fromAddress(),
    to: toEmail,
    subject: `Reset your GoFlyTexas Admin password`,
    html,
    replyTo: adminAddress(),
  });
  throwIfError(error);
}

function throwIfError(error: { name?: string; message?: string } | null): void {
  if (error) {
    const msg = error.message ?? error.name ?? 'Resend send failed';
    throw new Error(`Resend: ${msg}`);
  }
}

function escape(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * A suggestion or bug report from the team, mailed to whoever looks after the
 * hub (`SUGGESTION_NOTIFY_EMAILS`). With that unset nothing is sent: the
 * Suggestions page is the record either way.
 */
export function suggestionRecipients(env: Record<string, string | undefined> = process.env): string[] {
  return parseEmailList(env.SUGGESTION_NOTIFY_EMAILS);
}

export async function sendSuggestionNotice(s: {
  kind: 'suggestion' | 'bug';
  body: string;
  authorName: string;
  hasPicture: boolean;
}): Promise<void> {
  const to = suggestionRecipients();
  if (to.length === 0) return;
  const label = s.kind === 'bug' ? 'Bug' : 'Suggestion';
  const first = s.body.split('\n')[0].slice(0, 70);
  await getResend().emails.send({
    from: fromAddress(),
    to,
    subject: `GoFlyTexas hub · ${label} from ${s.authorName}: ${first}`,
    html: wrap(`
      <p style="margin:0 0 4px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#0c2340;font-weight:700;">${label} from ${escape(s.authorName)}</p>
      <p style="white-space:pre-wrap;margin:0 0 16px;">${escape(s.body)}</p>
      ${s.hasPicture ? '<p style="margin:0 0 16px;color:#6b7280;">A picture is attached to it in the hub.</p>' : ''}
      <p><a href="${SITE_URL}/admin/suggestions" style="color:#0c2340;font-weight:700;">Open Suggestions</a></p>`),
  });
}

/**
 * A reply in the conversation on a suggestion, mailed to the people who look after the hub,
 * never to the one who wrote it. The person who sent the suggestion is told in the app (the
 * mark on the Suggestions tab), not by email.
 */
export async function sendSuggestionReplyNotice(r: {
  kind: 'suggestion' | 'bug';
  suggestionBody: string;
  suggestionAuthor: string;
  replyBody: string;
  replyAuthor: string;
  replierEmail: string | null;
  hasPicture: boolean;
  done: boolean;
}): Promise<void> {
  const to = replyNoticeRecipients(suggestionRecipients(), r.replierEmail);
  if (to.length === 0) return;
  const label = r.kind === 'bug' ? 'bug' : 'suggestion';
  const first = r.suggestionBody.split('\n')[0].slice(0, 60);
  const { error } = await getResend().emails.send({
    from: fromAddress(),
    to,
    subject: `GoFlyTexas hub · ${r.replyAuthor} replied on ${r.suggestionAuthor}'s ${label}: ${first}`,
    html: wrap(`
      <p style="margin:0 0 4px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#0c2340;font-weight:700;">Reply from ${escape(r.replyAuthor)}${r.done ? ' · marked done' : ''}</p>
      ${r.replyBody ? `<p style="white-space:pre-wrap;margin:0 0 16px;">${escape(r.replyBody)}</p>` : ''}
      ${r.hasPicture ? '<p style="margin:0 0 16px;color:#6b7280;">A picture is attached to it in the hub.</p>' : ''}
      <p style="margin:0 0 4px;font-size:12px;color:#6b7280;">On the ${label} from ${escape(r.suggestionAuthor)}:</p>
      <p style="white-space:pre-wrap;margin:0 0 16px;color:#6b7280;border-left:3px solid #e5e7eb;padding-left:10px;">${escape(r.suggestionBody.slice(0, 600))}</p>
      <p><a href="${SITE_URL}/admin/suggestions?view=all" style="color:#0c2340;font-weight:700;">Open Suggestions</a></p>`),
  });
  throwIfError(error);
}

import { formatPhoneDisplay, formatSpoken, toE164 } from './phone';
import { PRESS_ONE_SECONDS, spokenName } from './ringThrough';
import { escapeXml, routeUrl, say, twiml, type Env } from './twilio';

/**
 * Calling a lead back through the business line (Jim 2026-11-22 and 11/27,
 * GFT-1122-06 / GFT-1127-06). The person presses a button on the lead email or
 * the lead sheet; we ring THEIR cell from our number, they press 1, and we
 * dial the customer, who sees the GoFlyTexas number. The conversation is
 * recorded, transcribed and written on the lead.
 *
 * Pure: the switch, who may be rung, the words and the TwiML. No DB, no
 * network.
 */

/** Off unless `VOICE_CALLBACK=on`: with it off there is no button anywhere and nothing is dialed. */
export function callbackOn(env: Env = process.env): boolean {
  return (env.VOICE_CALLBACK ?? '').trim().toLowerCase() === 'on';
}

/** How long our person's cell rings before we give up on them. */
export const CALLBACK_STAFF_RING_SECONDS = 25;
/** How long the customer's phone rings. */
export const CALLBACK_CUSTOMER_RING_SECONDS = 30;
/** A second press inside this window, while the first call is still going, dials nothing. */
export const CALLBACK_REDIAL_WAIT_SECONDS = 90;

export type CallbackStaff = { userId: string | null; name: string; phone: string | null };

export type CallbackRefusal =
  | 'off'
  | 'no_line'
  | 'no_customer_phone'
  | 'no_person'
  | 'no_cell'
  | 'own_number'
  | 'in_progress'
  | 'failed';

export type CallbackPlan =
  | { ok: true; staff: { userId: string | null; name: string; phone: string }; customer: string }
  | { ok: false; why: CallbackRefusal };

/**
 * May this callback be placed, and between which two phones. `reserved` are
 * our own lines (ringing one loops back in); `live` is true while an earlier
 * press for this lead is still ringing or talking.
 */
export function planCallback(i: {
  on: boolean;
  lineReady: boolean;
  leadPhone: string | null | undefined;
  staff: CallbackStaff | null;
  reserved: ReadonlySet<string>;
  live: boolean;
}): CallbackPlan {
  if (!i.on) return { ok: false, why: 'off' };
  if (!i.lineReady) return { ok: false, why: 'no_line' };
  const customer = toE164(i.leadPhone);
  if (!customer || i.reserved.has(customer)) return { ok: false, why: 'no_customer_phone' };
  if (!i.staff) return { ok: false, why: 'no_person' };
  const cell = toE164(i.staff.phone);
  if (!cell) return { ok: false, why: 'no_cell' };
  if (i.reserved.has(cell) || cell === customer) return { ok: false, why: 'own_number' };
  if (i.live) return { ok: false, why: 'in_progress' };
  return { ok: true, staff: { userId: i.staff.userId, name: i.staff.name, phone: cell }, customer };
}

/** What the page says when a callback was not placed. */
export function callbackRefusalWords(why: CallbackRefusal, staffName?: string | null): string {
  switch (why) {
    case 'off':
      return 'Calling back through the GoFlyTexas line is switched off. Call from your own phone.';
    case 'no_line':
      return 'The GoFlyTexas line is not set up to place calls. Call from your own phone.';
    case 'no_customer_phone':
      return 'This lead has no phone number we can dial.';
    case 'no_person':
      return 'This lead belongs to nobody yet, so there is no cell to ring. Open the lead in admin and call from there.';
    case 'no_cell':
      return `No cell is saved for ${staffName || 'you'}. An admin saves it on the Users page; until then, call from your own phone.`;
    case 'own_number':
      return `The cell saved for ${staffName || 'you'} cannot be rung from our line. An admin can correct it on the Users page.`;
    case 'in_progress':
      return 'A callback to this lead is already ringing or under way. Nothing new was dialed.';
    case 'failed':
      return 'The call could not be placed. Nothing was dialed; call from your own phone.';
  }
}

/** "…ending 4026", for telling the person which phone is about to ring without printing the number. */
export function cellEnding(phone: string | null | undefined): string | null {
  const e = toE164(phone);
  return e ? e.slice(-4) : null;
}

/** What our person hears when they pick up. */
export function callbackWhisperLine(leadName: string | null | undefined, customerE164: string | null): string {
  const name = leadName && leadName !== 'Unknown caller' ? spokenName(leadName) : null;
  const who = name ?? formatSpoken(customerE164) ?? 'your lead';
  return `GoFlyTexas callback to ${who}. Press 1 and we will ring them now.`;
}

/** Our person's leg: say who we are about to call, wait for a 1. No 1 → nothing is dialed. */
export function callbackWhisperTwiml(i: { baseUrl: string; line: string; voice?: string }): string {
  const action = routeUrl(i.baseUrl, '/api/voice/twilio/callback/go');
  return twiml(
    `<Gather input="dtmf" numDigits="1" timeout="${PRESS_ONE_SECONDS}" action="${escapeXml(action)}" method="POST">${say(i.line, i.voice)}</Gather>${say('No key pressed. Nothing was dialed.', i.voice)}<Hangup/>`,
  );
}

/** Dial the customer from our number, recorded on two channels like every answered call. */
export function callbackDialTwiml(i: { baseUrl: string; customer: string; callerId: string }): string {
  const recording = routeUrl(i.baseUrl, '/api/voice/twilio/recording');
  const action = routeUrl(i.baseUrl, '/api/voice/twilio/callback/done');
  return twiml(
    `<Dial callerId="${escapeXml(i.callerId)}" timeout="${CALLBACK_CUSTOMER_RING_SECONDS}" answerOnBridge="true" ringTone="us" record="record-from-answer-dual" recordingStatusCallback="${escapeXml(recording)}" recordingStatusCallbackEvent="completed absent" recordingStatusCallbackMethod="POST" action="${escapeXml(action)}" method="POST" timeLimit="3600"><Number>${escapeXml(i.customer)}</Number></Dial>`,
  );
}

export type CallbackEnd = 'spoke' | 'no_answer' | 'busy' | 'failed';

/** How the dial to the customer ended, from Twilio's DialCallStatus. */
export function callbackEnd(dialStatus: string | null | undefined): CallbackEnd {
  switch ((dialStatus ?? '').toLowerCase()) {
    case 'completed':
    case 'answered':
      return 'spoke';
    case 'busy':
      return 'busy';
    case 'no-answer':
      return 'no_answer';
    default:
      return 'failed';
  }
}

/** What our person hears after the dial, before we hang up. */
export function callbackAfterDialTwiml(end: CallbackEnd, voice?: string): string {
  const line =
    end === 'spoke'
      ? null
      : end === 'busy'
        ? 'Their line was busy.'
        : end === 'no_answer'
          ? 'They did not pick up.'
          : 'The call did not go through.';
  return twiml(`${line ? say(line, voice) : ''}<Hangup/>`);
}

const THROUGH = 'Called back through the GoFlyTexas line';

/** The lead-sheet note for a callback that did not become a conversation. */
export function callbackMissNote(end: Exclude<CallbackEnd, 'spoke'>): string {
  if (end === 'busy') return `${THROUGH}: the line was busy.`;
  if (end === 'no_answer') return `${THROUGH}: no answer.`;
  return `${THROUGH}: the call did not go through.`;
}

/** The lead-sheet note for a callback that connected, written once the recording is transcribed. */
export function callbackTalkNote(i: {
  durationSec: number | null;
  summary: string | null;
  followUps?: string[];
  booking?: string | null;
}): string {
  const mins = i.durationSec && i.durationSec > 0 ? Math.max(1, Math.round(i.durationSec / 60)) : null;
  const head = `${THROUGH}${mins ? ` (${mins} min)` : ''}`;
  const lines = [i.summary ? `${head}: ${i.summary}` : `${head}. Nothing could be made out on the recording.`];
  if (i.booking) lines.push(`Booked: ${i.booking}`);
  if (i.followUps?.length) lines.push(`Follow-ups: ${i.followUps.join('; ')}`);
  return lines.join('\n');
}

/**
 * Where a callback stands, for the Calls page. Null once it has a summary of
 * its own to show (a conversation that was transcribed).
 */
export function callbackStatusWords(status: string, endedReason: string | null | undefined): string | null {
  if (status === 'ringing') return "Ringing our person's cell.";
  if (status === 'answered') return 'Connected. The notes follow when the recording is transcribed.';
  if (status === 'no_message') {
    switch (endedReason) {
      case 'callback:not-taken':
        return 'Our person did not pick up or did not press 1. Nobody was dialed.';
      case 'callback:no_answer':
        return 'The customer did not answer.';
      case 'callback:busy':
        return "The customer's line was busy.";
      default:
        return 'The call to the customer did not go through.';
    }
  }
  return null;
}

/** One line for the Calls page and the lead sheet. */
export function callbackWords(i: { staffName: string | null; toNumber: string | null }): string {
  const to = formatPhoneDisplay(i.toNumber);
  return `Callback by ${i.staffName ?? 'the team'}${to ? ` to ${to}` : ''}, through our line.`;
}

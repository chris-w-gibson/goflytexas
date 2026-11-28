import type { Call } from '@/lib/db/schema';
import {
  CALLBACK_REDIAL_WAIT_SECONDS,
  CALLBACK_STAFF_RING_SECONDS,
  callbackAfterDialTwiml,
  callbackDialTwiml,
  callbackEnd,
  callbackMissNote,
  callbackWhisperLine,
  callbackWhisperTwiml,
  planCallback,
  type CallbackEnd,
  type CallbackRefusal,
  type CallbackStaff,
} from './callback';
import { hangupTwiml, routeUrl, say, twiml } from './twilio';
import type { TwilioRest } from './twilioRest';

/**
 * The order of events in a callback through our line, with the database and
 * the phone network passed in so every step is tested without either.
 *
 *   press the button → our person's cell rings (`startCallback`)
 *   they pick up     → they hear who we are about to call (`onStaffAnswered`)
 *   they press 1     → the customer is dialed from our number (`onPressedOne`)
 *   the dial ends    → a miss is noted on the lead; a conversation is stamped
 *                      as contact and its notes follow when the recording is
 *                      transcribed (`onDialDone`)
 *   their leg ends   → a call they never took is closed (`onStaffLegEnded`)
 */

export type CallbackStore = {
  create(i: { callSid: string; leadId: string; staffName: string; staffPhone: string; customer: string; now: Date }): Promise<void>;
  /** An earlier press for this lead that is still ringing or talking. */
  live(leadId: string, since: Date): Promise<boolean>;
  get(callSid: string): Promise<Call | undefined>;
  /** ringing → answered. Undefined when the call is not a callback that is ringing. */
  pressedOne(callSid: string, now: Date): Promise<Call | undefined>;
  /** ringing → closed, never taken. */
  notTaken(callSid: string, now: Date): Promise<boolean>;
  talked(callSid: string, i: { durationSec: number | null; dialCallSid: string | null; now: Date }): Promise<Call | undefined>;
  missed(callSid: string, i: { end: CallbackEnd; dialCallSid: string | null; now: Date }): Promise<Call | undefined>;
  legEnded(callSid: string, now: Date): Promise<void>;
  leadName(leadId: string): Promise<string | null>;
  note(leadId: string, authorName: string, body: string): Promise<void>;
  contacted(leadId: string, at: Date): Promise<void>;
};

export type CallbackDeps = {
  on: boolean;
  store: CallbackStore;
  twilio: TwilioRest | null;
  baseUrl: string;
  /** Our own number: what the customer sees, and what our person's cell shows. */
  from: string | null;
  reserved: ReadonlySet<string>;
  voice?: string;
  now: () => Date;
};

export type CallbackStart =
  | { ok: true; staffName: string; cellEnding: string }
  | { ok: false; why: CallbackRefusal };

/** The author on a lead note written by a callback, the same shape answered calls use. */
export function callbackAuthor(staffName: string | null | undefined): string {
  return `${staffName || 'Team'} (phone)`;
}

/** Ring our person's cell. Nothing reaches the customer until that person presses 1. */
export async function startCallback(
  deps: CallbackDeps,
  i: { lead: { id: string; phone: string | null }; staff: CallbackStaff | null },
): Promise<CallbackStart> {
  const now = deps.now();
  const twilio = deps.twilio;
  const from = deps.from;
  // The cheap refusals first, so a switched-off feature never touches the database.
  const pre = planCallback({
    on: deps.on,
    lineReady: !!twilio && !!from,
    leadPhone: i.lead.phone,
    staff: i.staff,
    reserved: deps.reserved,
    live: false,
  });
  if (!pre.ok) return pre;
  if (!twilio || !from) return { ok: false, why: 'no_line' };
  const live = await deps.store.live(i.lead.id, new Date(now.getTime() - CALLBACK_REDIAL_WAIT_SECONDS * 1000));
  if (live) return { ok: false, why: 'in_progress' };

  let sid: string;
  try {
    ({ sid } = await twilio.createCall({
      to: pre.staff.phone,
      from,
      url: routeUrl(deps.baseUrl, '/api/voice/twilio/callback/connect'),
      statusCallback: routeUrl(deps.baseUrl, '/api/voice/twilio/callback/status'),
      timeoutSec: CALLBACK_STAFF_RING_SECONDS,
    }));
  } catch (err) {
    console.error('callback: could not ring our person', err instanceof Error ? err.message : err);
    return { ok: false, why: 'failed' };
  }
  await deps.store.create({
    callSid: sid,
    leadId: i.lead.id,
    staffName: pre.staff.name,
    staffPhone: pre.staff.phone,
    customer: pre.customer,
    now,
  });
  return { ok: true, staffName: pre.staff.name, cellEnding: pre.staff.phone.slice(-4) };
}

const lost = (voice?: string) =>
  twiml(`${say('This callback could not be found. Nothing was dialed.', voice)}<Hangup/>`);

/** Our person picked up: tell them who we are about to call and wait for a 1. */
export async function onStaffAnswered(deps: CallbackDeps, callSid: string): Promise<string> {
  const row = await deps.store.get(callSid);
  if (!row || row.status !== 'ringing') return lost(deps.voice);
  const name = row.leadId ? await deps.store.leadName(row.leadId).catch(() => null) : null;
  return callbackWhisperTwiml({
    baseUrl: deps.baseUrl,
    line: callbackWhisperLine(name, row.toNumber),
    voice: deps.voice,
  });
}

/** The keypress. Only a 1 on a callback that is still waiting dials the customer. */
export async function onPressedOne(deps: CallbackDeps, i: { callSid: string; digits: string }): Promise<string> {
  if (i.digits.trim() !== '1') return twiml(`${say('Nothing was dialed.', deps.voice)}<Hangup/>`);
  if (!deps.on || !deps.from) return lost(deps.voice);
  const row = await deps.store.pressedOne(i.callSid, deps.now());
  if (!row?.toNumber) return lost(deps.voice);
  return callbackDialTwiml({ baseUrl: deps.baseUrl, customer: row.toNumber, callerId: deps.from });
}

/** The dial to the customer is over. */
export async function onDialDone(
  deps: CallbackDeps,
  i: { callSid: string; dialStatus: string | null | undefined; durationSec: number | null; dialCallSid: string | null },
): Promise<string> {
  const now = deps.now();
  const end = callbackEnd(i.dialStatus);
  if (end === 'spoke') {
    const row = await deps.store.talked(i.callSid, { durationSec: i.durationSec, dialCallSid: i.dialCallSid, now });
    // They spoke (or a voicemail was left): that is the response. The notes follow with the transcript.
    if (row?.leadId) await deps.store.contacted(row.leadId, now).catch((err) => console.error('callback: contact stamp failed', err));
    return hangupTwiml();
  }
  const row = await deps.store.missed(i.callSid, { end, dialCallSid: i.dialCallSid, now });
  if (row?.leadId) {
    await deps.store
      .note(row.leadId, callbackAuthor(row.answeredByName), callbackMissNote(end))
      .catch((err) => console.error('callback: miss note failed', err));
  }
  return callbackAfterDialTwiml(end, deps.voice);
}

/** Our person's leg is over. A call they never took (no answer, no 1) is closed; nothing goes on the lead. */
export async function onStaffLegEnded(deps: CallbackDeps, callSid: string): Promise<void> {
  const now = deps.now();
  if (await deps.store.notTaken(callSid, now)) return;
  await deps.store.legEnded(callSid, now);
}

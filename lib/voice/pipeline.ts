import Anthropic from '@anthropic-ai/sdk';
import type { Call, Lead } from '@/lib/db/schema';
import {
  claimTranscription,
  countPipelineCallsSince,
  finalizeCall,
  getCallById,
  getCallByPlatformId,
  linkChildCall,
  upsertCallEnded,
  upsertTwilioCall,
} from '@/lib/calls';
import { sendAdminNotification } from '@/lib/email';
import { textLeadOwner } from '@/lib/leadText';
import {
  addLeadNote,
  createLead,
  findRecentLeadByPhone,
  markContactedAt,
  recordEmailEvent,
} from '@/lib/leads';
import { leadMovesToTaker, turnToMakeUp } from '@/lib/rotation';
import { giveLeadToSafely, handOutLeadSafely, handOutSoftLeadSafely, ownerOf } from '@/lib/rotationStore';
import { callbackTalkNote } from './callback';
import { callbackAuthor } from './callbackFlow';
import {
  callbackWantedOf,
  extractCall,
  fallbackExtraction,
  isRecentDuplicate,
  isSoftCall,
  type ExtractionMode,
} from './extract';
import {
  normalizeFromCallRow,
  normalizeRetellCallEnded,
  normalizeVapiEndOfCall,
} from './normalize';
import { leadPhoneKey } from './phone';
import { askedForPerson, ringOutcome, type RingThroughState } from './ringThrough';
import { testCallerFor } from './testCallerStore';
import { classifyCall, classifyHumanCall } from './transcript';
import { transcribeRecording, twilioTranscribeOpts } from './transcribe';
import { recordingLink } from './twilio';
import {
  TERMINAL_CALL_STATUSES,
  type CallExtraction,
  type CallStatus,
  type NormalizedCallEnd,
  type VoicePlatform,
} from './types';

export function voiceModel(): string {
  return process.env.VOICE_MODEL ?? process.env.CHAT_MODEL ?? 'claude-haiku-4-5';
}

export function dailyCallLimit(): number {
  const n = Number(process.env.VOICE_DAILY_CALL_LIMIT ?? 60);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 60;
}

export function startOfUtcDay(now: Date = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL ?? 'https://www.goflytexas.com').replace(/\/+$/, '');
}

let client: Anthropic | null = null;
function getClient(): Anthropic {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY is not set');
  client ??= new Anthropic();
  return client;
}

function whenCT(d: Date | null): string {
  return (d ?? new Date()).toLocaleString('en-US', {
    timeZone: 'America/Chicago',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

const AI_AUTHOR = 'AI phone agent';

/**
 * The ring-through on this call, read from the caller's Twilio row (the
 * assistant's own row points at it). Null = nobody was rung on this call.
 */
async function ringStateFor(call: Call): Promise<RingThroughState | null> {
  try {
    if (call.platform === 'twilio') return call.ringThrough ?? null;
    const parentSid = call.parentCallId ?? (await getCallById(call.id))?.parentCallId;
    return parentSid ? ((await getCallByPlatformId(parentSid))?.ringThrough ?? null) : null;
  } catch (err) {
    console.error('voice pipeline: ring-through lookup failed', err);
    return null;
  }
}

/**
 * `real`: an admin said a call marked as a test was a real caller after all
 * (Calls page, "File as a real call"), so the own-phone check is stepped over.
 */
export type ProcessOpts = { real?: boolean };

/**
 * Turn a finished platform call (Vapi/Retell) into a lead + owner alert.
 * Idempotent: a retried webhook for a call that already produced a lead, or
 * was already filed as a test, returns immediately.
 */
export async function processCallEnd(
  n: NormalizedCallEnd,
  rawPayload: unknown,
  opts?: ProcessOpts,
): Promise<Call> {
  const call = await upsertCallEnded(n, rawPayload);

  if (n.platform !== 'twilio') {
    // A Vapi call that Twilio handed off has a parent row; link them so the
    // admin shows one physical call and nothing is double-counted.
    await linkChildCall({
      childPlatformCallId: n.platformCallId,
      explicitParentSid: n.parentCallId,
      fromNumber: n.fromNumber,
      startedAt: n.startedAt ?? call.startedAt,
    }).catch((err) => console.error('voice pipeline: linkChildCall failed', err));
  }

  if (call.status === 'processed' && call.leadId) return call;
  if (call.status === 'test' && !opts?.real) return call;

  try {
    return await processStoredCall(call, n, opts);
  } catch (err) {
    await finalizeCall(call.id, { status: 'failed' }).catch(() => undefined);
    throw err;
  }
}

/**
 * A callback we placed through our line (Jim 2026-11-22: "they returned the
 * call. Here's the conversation."). The lead is known from the moment the
 * button was pressed, so nothing is created, handed out or emailed: the
 * conversation is summarised and written on that lead under the person's name.
 * Re-running a call that was already filed refreshes its summary and writes no
 * second note.
 */
async function processCallback(call: Call, n: NormalizedCallEnd): Promise<Call> {
  const staffName = n.answeredByName ?? 'Staff';
  const mode: ExtractionMode = { kind: 'human', staffName };
  const again = call.status === 'processed';
  const kind = classifyHumanCall({ durationSec: n.durationSec, turns: n.transcript });
  let heard: CallExtraction | null = null;
  if (kind !== 'no_message') {
    heard =
      (await countPipelineCallsSince(startOfUtcDay())) > dailyCallLimit()
        ? fallbackExtraction(n.transcript, n.toNumber, mode)
        : await extractCall(getClient(), voiceModel(), n.transcript, n.toNumber, mode);
  }
  if (call.leadId && !again) {
    await addLeadNote({
      leadId: call.leadId,
      authorName: callbackAuthor(staffName),
      body: callbackTalkNote({
        durationSec: n.durationSec,
        summary: heard?.summary ?? null,
        followUps: heard?.followUps,
        booking: heard?.booking,
      }),
    });
    await markContactedAt(call.leadId, n.endedAt ?? n.startedAt ?? new Date());
  }
  await finalizeCall(call.id, {
    status: 'processed',
    ...(heard ? { extracted: heard, summary: heard.summary } : {}),
    transcriptionStatus: 'done',
  });
  return (await getCallById(call.id)) ?? call;
}

/**
 * The single post-call brain. Branches on who answered:
 * - ai:    AI-shaped no-message/spam heuristics, "Missed call" alert with ack
 * - human: gentler classifier, staff-aware extraction, lead stamped as a human
 *          touch at call end, "Answered by …" alert without the ack button
 */
export async function processStoredCall(
  call: Call,
  n: NormalizedCallEnd,
  opts?: ProcessOpts,
): Promise<Call> {
  // Before anything else: a callback's "from" is our own person's cell, which
  // the own-phone check below would file as a test.
  if (call.direction === 'out') return processCallback(call, n);
  const human = n.answeredBy === 'human';
  const staffName = n.answeredByName ?? 'Staff';
  const mode: ExtractionMode = human ? { kind: 'human', staffName } : { kind: 'ai' };
  const notifyNoMessage = process.env.VOICE_NOTIFY_NO_MESSAGE === '1';
  const kind = human
    ? classifyHumanCall({ durationSec: n.durationSec, turns: n.transcript })
    : classifyCall({ durationSec: n.durationSec, turns: n.transcript });

  // One of our own phones trying the line (Jim 2026-11-27): the call stays in
  // Calls with its summary so it can be listened back, and nothing else
  // happens: no lead, no note on an old lead, no turn used, no email.
  const tester = opts?.real ? null : await testCallerFor(n.fromNumber);
  if (tester) {
    let heard: CallExtraction | null = null;
    if (kind !== 'no_message') {
      try {
        heard =
          (await countPipelineCallsSince(startOfUtcDay())) > dailyCallLimit()
            ? fallbackExtraction(n.transcript, n.fromNumber, mode)
            : await extractCall(getClient(), voiceModel(), n.transcript, n.fromNumber, mode);
      } catch (err) {
        console.error('voice pipeline: test call summary failed', err);
      }
    }
    await finalizeCall(call.id, {
      status: 'test',
      ...(heard ? { extracted: heard, summary: heard.summary } : {}),
      ...(human ? { transcriptionStatus: 'done' as const } : {}),
    });
    return (await getCallById(call.id)) ?? call;
  }

  let extracted: CallExtraction;
  if (kind === 'no_message') {
    if (human || !notifyNoMessage) {
      await finalizeCall(call.id, {
        status: 'no_message',
        ...(human ? { transcriptionStatus: 'done' as const } : {}),
      });
      return (await getCallById(call.id)) ?? call;
    }
    extracted = {
      summary: 'Missed call, no message left.',
      callerName: null,
      callbackPhone: null,
      interest: null,
      preferredTime: null,
      spam: false,
      spamReason: null,
    };
  } else {
    const overCap = (await countPipelineCallsSince(startOfUtcDay())) > dailyCallLimit();
    extracted = overCap
      ? fallbackExtraction(n.transcript, n.fromNumber, mode)
      : await extractCall(getClient(), voiceModel(), n.transcript, n.fromNumber, mode);
  }

  if (extracted.spam) {
    await finalizeCall(call.id, {
      status: 'spam',
      extracted,
      summary: extracted.summary,
      ...(human ? { transcriptionStatus: 'done' as const } : {}),
    });
    return (await getCallById(call.id)) ?? call;
  }

  const phone = leadPhoneKey(extracted.callbackPhone ?? n.fromNumber);
  const followUps = extracted.followUps ?? [];
  const message = [
    extracted.summary,
    extracted.booking ? `Booked: ${extracted.booking}` : null,
    followUps.length ? `Follow-ups:\n${followUps.map((f) => `- ${f}`).join('\n')}` : null,
    extracted.preferredTime ? `Caller mentioned: ${extracted.preferredTime}` : null,
  ]
    .filter(Boolean)
    .join('\n\n');

  // How a ring-through on this call ended. Null outcome = the caller never asked for a
  // person, or left before anyone could take it.
  const ringState = await ringStateFor(call);
  const ring = ringOutcome(ringState);

  // "Recent" is judged against the call itself, not the wall clock, so a
  // reprocessed or late-arriving call dedupes the same way it would have live.
  const callTime = n.endedAt ?? n.startedAt ?? new Date();
  let lead: Lead | undefined = phone
    ? await findRecentLeadByPhone(phone, new Date(callTime.getTime() - 24 * 60 * 60 * 1000))
    : undefined;
  let repeat = false;
  if (lead && isRecentDuplicate(lead, callTime)) {
    repeat = true;
    // Repeat caller within a day — note it on the existing lead, no twin.
    await addLeadNote({
      leadId: lead.id,
      authorName: human ? `${staffName} (phone)` : AI_AUTHOR,
      body: human
        ? `Answered by ${staffName} ${whenCT(n.endedAt)}: ${extracted.summary}${
            followUps.length ? `\nFollow-ups: ${followUps.join('; ')}` : ''
          }`
        : `Called again ${whenCT(n.endedAt)}: ${extracted.summary}`,
    });
  } else {
    lead = await createLead({
      name: extracted.callerName ?? 'Unknown caller',
      email: null,
      phone,
      flightInterest: extracted.interest,
      preferredContact: 'phone',
      message,
      source: 'phone',
      attribution: { utm_source: 'phone', utm_campaign: human ? 'answered-call' : 'missed-call' },
      // Every call the assistant handled is a soft lead, unless the caller asked for a
      // person (Jim 2026-12-01, widened 12-11).
      soft: isSoftCall({ human, askedForPerson: askedForPerson(ringState) }),
      // A lead filed from a live-answered call existed from the moment the
      // phone rang; otherwise its first response would predate its creation.
      ...(human && n.startedAt ? { createdAt: n.startedAt } : {}),
    });
  }

  if (human) {
    // The human already spoke to them: that IS the first response.
    await markContactedAt(lead.id, n.endedAt ?? n.startedAt ?? new Date());
  }

  await finalizeCall(call.id, {
    status: kind === 'no_message' ? 'no_message' : 'processed',
    leadId: lead.id,
    summary: extracted.summary,
    extracted,
    ...(human ? { transcriptionStatus: 'done' as const } : {}),
  });

  // A call nobody answered is a lead like any other (Jim 2026-11-22: "the
  // phone calls we want to treat just like we're treating the internet leads…
  // the voicemail will go to them"): it goes to the next person in the
  // rotation. A repeat caller stays with whoever already has them. A call a
  // person answered is theirs already and is not handed out.
  //
  // A caller who asked for a person (Jim 2026-12-01, replacing the 11/27
  // rule): when somebody took the call the lead is theirs. If it was not their
  // turn, whoever was up stays up and the taker is passed over later
  // (`giveLeadTo`). When nobody took it, the lead goes to the person whose
  // turn it was, as any other lead would.
  //
  // A caller who already had a lead and rang again (Jim 2026-12-15): when
  // somebody other than the lead's owner took that call before the owner had
  // reached them, the lead moves to the taker, and the first owner gets the
  // next lead ahead of the list, because their turn bought them nothing.
  let owner: Awaited<ReturnType<typeof ownerOf>> = null;
  if (ring?.kind === 'taken') {
    if (!lead.ownerId) {
      owner = (await giveLeadToSafely(lead.id, ring.userId)) ?? (await handOutLeadSafely(lead.id));
    } else if (leadMovesToTaker(lead, ring.userId)) {
      const before = await ownerOf(lead);
      const makeUpFor = turnToMakeUp(lead);
      const moved = await giveLeadToSafely(lead.id, ring.userId, undefined, { makeUpFor });
      if (moved) {
        await addLeadNote({
          leadId: lead.id,
          authorName: AI_AUTHOR,
          body: `${moved.name} took this caller's call ${whenCT(n.endedAt)}, so the lead moved to them${
            before ? ` from ${before.name}` : ''
          }.${before && makeUpFor ? ` ${before.name} gets the next lead ahead of the list.` : ''}`,
        });
      }
      owner = moved ?? before;
    } else {
      owner = await ownerOf(lead);
    }
  } else if (!human) {
    owner = lead.ownerId
      ? await ownerOf(lead)
      : lead.soft
        ? // A soft lead has its own rotation and uses nobody's turn.
          await handOutSoftLeadSafely(lead.id)
        : // Nobody picked up: the lead goes to the person whose turn it was (Jim 2026-12-01).
          await handOutLeadSafely(lead.id);
  }

  const fresh = (await getCallById(call.id)) ?? call;
  try {
    await sendAdminNotification(lead, {
      owner,
      call: {
        id: call.id,
        durationSec: n.durationSec,
        fromNumber: n.fromNumber,
        summary: extracted.summary,
        recordingUrl: recordingLink(fresh, siteUrl()),
        repeat,
        answeredBy: human ? 'human' : 'ai',
        answeredByName: n.answeredByName,
        followUps,
        booking: extracted.booking ?? null,
        transcript: n.transcript,
        soft: lead.soft === true && !human && ring?.kind !== 'taken',
        callbackWanted: callbackWantedOf(extracted),
        putThroughTo: !human && ring?.kind === 'taken' ? ring.name : null,
        rangNoAnswer:
          ring?.kind === 'missed'
            ? ring.tried.map((p) => p.name)
            : ring?.kind === 'taken'
              ? ring.missed.map((p) => p.name)
              : [],
      },
    });
    await recordEmailEvent({ leadId: lead.id, kind: 'admin_notify' });
    // The same plain text a website lead gets (off unless LEAD_TEXT=on). Not to
    // someone who just took this caller: they were on the call.
    if (owner && ring?.kind !== 'taken') void textLeadOwner(owner.id);
  } catch (err) {
    await recordEmailEvent({
      leadId: lead.id,
      kind: 'admin_notify',
      error: String(err instanceof Error ? err.message : err),
    });
  }

  return fresh;
}

const inFlight = new Map<string, Promise<{ call: Call } | { skipped: string }>>();

/**
 * Human-answered Twilio call: transcribe the dual-channel recording, then run
 * the brain. Idempotent via the transcription_status claim; `force` re-runs a
 * finished row (admin Reprocess).
 */
export async function processTwilioCall(
  callSid: string,
  opts?: { force?: boolean } & ProcessOpts,
): Promise<{ call: Call } | { skipped: string }> {
  const existing = inFlight.get(callSid);
  if (existing) return existing;
  const job = (async () => {
    const row = await getCallByPlatformId(callSid);
    if (!row || row.platform !== 'twilio') return { skipped: 'unknown call' };
    if (row.answeredBy !== 'human') return { skipped: 'not human-answered' };
    if (!opts?.force && TERMINAL_CALL_STATUSES.has(row.status as CallStatus)) {
      return { skipped: `already ${row.status}` };
    }
    if (!row.recordingUrl) return { skipped: 'no recording yet' };
    if (opts?.force) await upsertTwilioCall({ callSid, transcriptionStatus: 'pending' });

    const claimed = await claimTranscription(callSid);
    if (!claimed) return { skipped: 'transcription already running or done' };

    try {
      let fresh = claimed;
      if (opts?.force || !fresh.transcript?.length) {
        const { turns, raw } = await transcribeRecording(
          fresh.recordingUrl!,
          fresh.direction === 'out' ? { ...twilioTranscribeOpts(), callerChannel: 1 } : twilioTranscribeOpts(),
        );
        fresh = await upsertTwilioCall({
          callSid,
          transcript: turns,
          event: { name: 'deepgram', payload: raw },
        });
      }
      const call = await processStoredCall(fresh, normalizeFromCallRow(fresh), { real: opts?.real });
      return { call };
    } catch (err) {
      await finalizeCall(claimed.id, { status: 'failed', transcriptionStatus: 'failed' }).catch(
        () => undefined,
      );
      throw err;
    }
  })();
  inFlight.set(callSid, job);
  try {
    return await job;
  } finally {
    inFlight.delete(callSid);
  }
}

/** Normalize a raw platform payload and process it (webhook + admin Reprocess). */
export async function processRawPayload(
  platform: VoicePlatform,
  body: unknown,
  opts?: ProcessOpts,
): Promise<{ call: Call } | { ignored: string }> {
  let n: NormalizedCallEnd | null;
  switch (platform) {
    case 'vapi':
      n = normalizeVapiEndOfCall(body);
      break;
    case 'retell':
      n = normalizeRetellCallEnded(body);
      break;
    case 'twilio':
      throw new Error('twilio rows are rebuilt from stored state; use processTwilioCall');
    default:
      return { ignored: `unknown platform ${String(platform)}` };
  }
  if (!n) return { ignored: 'no call id in payload' };
  const call = await processCallEnd(n, body, opts);
  return { call };
}

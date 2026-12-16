import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Call, Lead } from '@/lib/db/schema';

vi.mock('@/lib/calls', () => ({
  claimTranscription: vi.fn(),
  countPipelineCallsSince: vi.fn(async () => 0),
  finalizeCall: vi.fn(async () => undefined),
  getCallById: vi.fn(),
  getCallByPlatformId: vi.fn(),
  linkChildCall: vi.fn(async () => null),
  upsertCallEnded: vi.fn(),
  upsertTwilioCall: vi.fn(),
}));
vi.mock('@/lib/leads', () => ({
  addLeadNote: vi.fn(async () => undefined),
  createLead: vi.fn(),
  findRecentLeadByPhone: vi.fn(async () => undefined),
  markContactedAt: vi.fn(async () => undefined),
  recordEmailEvent: vi.fn(async () => undefined),
}));
vi.mock('@/lib/email', () => ({ sendAdminNotification: vi.fn(async () => undefined) }));
vi.mock('@/lib/rotationStore', () => ({
  giveLeadToSafely: vi.fn(async () => null),
  handOutLeadSafely: vi.fn(async () => null),
  handOutSoftLeadSafely: vi.fn(async () => null),
  ownerOf: vi.fn(async () => null),
}));
vi.mock('../voice/extract', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../voice/extract')>();
  return { ...actual, extractCall: vi.fn() };
});
vi.mock('../voice/testCallerStore', () => ({ testCallerFor: vi.fn(async () => null) }));
vi.mock('../voice/transcribe', () => ({
  transcribeRecording: vi.fn(async () => ({ turns: [{ role: 'user', text: 'transcribed words here' }], raw: {}, channels: 2 })),
  twilioTranscribeOpts: vi.fn(() => ({ accountSid: 'a', authToken: 'b', deepgramKey: 'c' })),
}));

import * as calls from '@/lib/calls';
import * as leads from '@/lib/leads';
import { sendAdminNotification } from '@/lib/email';
import { giveLeadToSafely, handOutLeadSafely, handOutSoftLeadSafely, ownerOf } from '@/lib/rotationStore';
import { extractCall } from '../voice/extract';
import { testCallerFor } from '../voice/testCallerStore';
import { transcribeRecording } from '../voice/transcribe';
import { processCallEnd, processRawPayload, processTwilioCall } from '../voice/pipeline';

const startedAt = new Date('2026-08-29T15:00:00Z');
const endedAt = new Date('2026-08-29T15:04:00Z');

function row(over: Partial<Call> = {}): Call {
  return {
    id: 'call-uuid',
    platform: 'twilio',
    platformCallId: 'CA123',
    leadId: null,
    fromNumber: '+18175550142',
    toNumber: '+19402423072',
    forwardedFrom: null,
    startedAt,
    endedAt,
    durationSec: 240,
    status: 'answered',
    endedReason: 'dial:completed',
    recordingUrl: 'https://api.twilio.com/rec/RE1',
    transcript: [
      { role: 'assistant', text: 'GoFlyTexas, this is Jim.' },
      { role: 'user', text: 'Hi, I want a discovery flight Tuesday.' },
    ],
    summary: null,
    extracted: null,
    rawPayload: null,
    answeredBy: 'human',
    answeredByName: 'Jim',
    parentCallId: null,
    recordingSid: 'RE1',
    dialCallSid: 'CA456',
    transcriptionStatus: null,
    forwardedToAiAt: null,
    createdAt: startedAt,
    updatedAt: endedAt,
    ...over,
  } as Call;
}

const lead = { id: 'lead-1', createdAt: startedAt, contactToken: 'tok' } as unknown as Lead;
const extraction = {
  summary: 'Sarah wants a discovery flight Tuesday.',
  callerName: 'Sarah Mitchell',
  callbackPhone: null,
  interest: 'discovery',
  preferredTime: 'Tuesday',
  spam: false,
  spamReason: null,
  followUps: ['Jim to confirm Tuesday 3pm'],
  booking: 'Discovery flight, Tuesday 3pm',
};

beforeEach(() => {
  vi.clearAllMocks();
  process.env.ANTHROPIC_API_KEY = 'test';
  vi.mocked(leads.findRecentLeadByPhone).mockResolvedValue(undefined);
  vi.mocked(testCallerFor).mockResolvedValue(null);
  vi.mocked(calls.countPipelineCallsSince).mockResolvedValue(0);
  vi.mocked(calls.linkChildCall).mockResolvedValue(null);
  vi.mocked(extractCall).mockResolvedValue(extraction as never);
  vi.mocked(leads.createLead).mockResolvedValue(lead);
  vi.mocked(calls.getCallById).mockImplementation(async () => row({ status: 'processed', leadId: 'lead-1' }));
});

describe('processTwilioCall — human-answered', () => {
  it('extracts in human mode, files the lead as a live-answered human touch, emails the notes variant', async () => {
    const r = row();
    vi.mocked(calls.getCallByPlatformId).mockResolvedValue(r);
    vi.mocked(calls.claimTranscription).mockResolvedValue(r);

    const result = await processTwilioCall('CA123');
    expect('call' in result).toBe(true);
    expect(transcribeRecording).not.toHaveBeenCalled(); // transcript already on the row
    expect(vi.mocked(extractCall).mock.calls[0][4]).toEqual({ kind: 'human', staffName: 'Jim' });
    const created = vi.mocked(leads.createLead).mock.calls[0][0];
    expect(created.source).toBe('phone');
    expect(created.createdAt).toEqual(startedAt);
    expect(created.attribution).toEqual({ utm_source: 'phone', utm_campaign: 'answered-call' });
    expect(created.message).toContain('Booked: Discovery flight, Tuesday 3pm');
    expect(leads.markContactedAt).toHaveBeenCalledWith('lead-1', endedAt);
    const email = vi.mocked(sendAdminNotification).mock.calls[0][1]!.call!;
    expect(email.answeredBy).toBe('human');
    expect(email.answeredByName).toBe('Jim');
    expect(email.followUps).toEqual(['Jim to confirm Tuesday 3pm']);
    expect(email.recordingUrl).toMatch(/\/admin\/calls\/recording\/RE1$/);
    expect(calls.finalizeCall).toHaveBeenCalledWith(
      'call-uuid',
      expect.objectContaining({ status: 'processed', leadId: 'lead-1', transcriptionStatus: 'done' }),
    );
  });

  it('repeat caller within 24h → note by "Jim (phone)", still stamped, no twin lead', async () => {
    const r = row();
    vi.mocked(calls.getCallByPlatformId).mockResolvedValue(r);
    vi.mocked(calls.claimTranscription).mockResolvedValue(r);
    vi.mocked(leads.findRecentLeadByPhone).mockResolvedValue({ ...lead, createdAt: new Date(startedAt.getTime() - 3600_000) } as Lead);

    await processTwilioCall('CA123');
    expect(leads.createLead).not.toHaveBeenCalled();
    expect(vi.mocked(leads.addLeadNote).mock.calls[0][0].authorName).toBe('Jim (phone)');
    expect(leads.markContactedAt).toHaveBeenCalled();
  });

  it('transcribes when the row has no transcript yet, and when forced', async () => {
    const bare = row({ transcript: null });
    vi.mocked(calls.getCallByPlatformId).mockResolvedValue(bare);
    vi.mocked(calls.claimTranscription).mockResolvedValue(bare);
    vi.mocked(calls.upsertTwilioCall).mockResolvedValue(row());
    await processTwilioCall('CA123');
    expect(transcribeRecording).toHaveBeenCalledTimes(1);

    vi.clearAllMocks();
    vi.mocked(extractCall).mockResolvedValue(extraction as never);
    vi.mocked(leads.createLead).mockResolvedValue(lead);
    const done = row({ status: 'processed', leadId: 'lead-1' });
    vi.mocked(calls.getCallByPlatformId).mockResolvedValue(done);
    vi.mocked(calls.claimTranscription).mockResolvedValue(done);
    vi.mocked(calls.upsertTwilioCall).mockResolvedValue(done);
    vi.mocked(calls.getCallById).mockResolvedValue(done);
    await processTwilioCall('CA123', { force: true });
    expect(transcribeRecording).toHaveBeenCalledTimes(1);
    expect(calls.upsertTwilioCall).toHaveBeenCalledWith(expect.objectContaining({ transcriptionStatus: 'pending' }));
  });

  it('skips forwarded-to-AI parents, terminal rows and rows without a recording', async () => {
    vi.mocked(calls.getCallByPlatformId).mockResolvedValue(row({ answeredBy: 'ai', status: 'forwarded_to_ai' }));
    expect(await processTwilioCall('CA123')).toEqual({ skipped: 'not human-answered' });

    vi.mocked(calls.getCallByPlatformId).mockResolvedValue(row({ status: 'processed', leadId: 'lead-1' }));
    expect(await processTwilioCall('CA123')).toEqual({ skipped: 'already processed' });

    vi.mocked(calls.getCallByPlatformId).mockResolvedValue(row({ recordingUrl: null }));
    expect(await processTwilioCall('CA123')).toEqual({ skipped: 'no recording yet' });

    vi.mocked(calls.getCallByPlatformId).mockResolvedValue(row());
    vi.mocked(calls.claimTranscription).mockResolvedValue(undefined);
    expect(await processTwilioCall('CA123')).toEqual({ skipped: 'transcription already running or done' });
    expect(extractCall).not.toHaveBeenCalled();
    expect(leads.createLead).not.toHaveBeenCalled();
  });

  it('marks the row failed and rethrows when transcription blows up', async () => {
    const bare = row({ transcript: null });
    vi.mocked(calls.getCallByPlatformId).mockResolvedValue(bare);
    vi.mocked(calls.claimTranscription).mockResolvedValue(bare);
    vi.mocked(transcribeRecording).mockRejectedValueOnce(new Error('deepgram down'));
    await expect(processTwilioCall('CA123')).rejects.toThrow('deepgram down');
    expect(calls.finalizeCall).toHaveBeenCalledWith('call-uuid', { status: 'failed', transcriptionStatus: 'failed' });
  });
});

describe('processCallEnd — AI-answered (Vapi)', () => {
  it('links to a Twilio parent, extracts in AI mode, never stamps a human touch', async () => {
    const vapiRow = row({ platform: 'vapi', platformCallId: 'vapi-1', answeredBy: 'ai', answeredByName: null, status: 'received', recordingSid: null });
    vi.mocked(calls.upsertCallEnded).mockResolvedValue(vapiRow);
    vi.mocked(calls.getCallById).mockResolvedValue(row({ ...vapiRow, status: 'processed', leadId: 'lead-1' }));
    vi.mocked(extractCall).mockResolvedValue({ ...extraction, followUps: undefined, booking: undefined } as never);

    await processCallEnd(
      {
        platform: 'vapi',
        platformCallId: 'vapi-1',
        fromNumber: '+18175550142',
        toNumber: '+19402917613',
        forwardedFrom: null,
        startedAt,
        endedAt,
        durationSec: 90,
        endedReason: 'customer-ended-call',
        recordingUrl: 'https://s3/rec.wav',
        transcript: [{ role: 'user', text: 'I want a discovery flight please' }],
        platformSummary: null,
        answeredBy: 'ai',
        answeredByName: null,
        parentCallId: 'CA999',
      },
      {},
    );
    expect(calls.linkChildCall).toHaveBeenCalledWith(expect.objectContaining({ childPlatformCallId: 'vapi-1', explicitParentSid: 'CA999' }));
    expect(vi.mocked(extractCall).mock.calls[0][4]).toEqual({ kind: 'ai' });
    const created = vi.mocked(leads.createLead).mock.calls[0][0];
    expect(created.attribution).toEqual({ utm_source: 'phone', utm_campaign: 'missed-call' });
    expect(created.createdAt).toBeUndefined();
    expect(leads.markContactedAt).not.toHaveBeenCalled();
    expect(vi.mocked(sendAdminNotification).mock.calls[0][1]!.call!.answeredBy).toBe('ai');
  });
});

// Jim 2026-11-22: "the phone calls we want to treat just like we're treating
// the internet leads… the voicemail will go to them."
describe('who a phone lead goes to', () => {
  const mark = { id: 'user-mark', name: 'Mark King', email: 'mark@example.com' };
  const missed = {
    platform: 'vapi' as const,
    platformCallId: 'vapi-2',
    fromNumber: '+18175550142',
    toNumber: '+19402917613',
    forwardedFrom: null,
    startedAt,
    endedAt,
    durationSec: 90,
    endedReason: 'customer-ended-call',
    recordingUrl: null,
    transcript: [{ role: 'user' as const, text: 'I want a discovery flight please' }],
    platformSummary: null,
    answeredBy: 'ai' as const,
    answeredByName: null,
    parentCallId: null,
  };
  const aiRow = () =>
    row({ platform: 'vapi', platformCallId: 'vapi-2', answeredBy: 'ai', answeredByName: null, status: 'received' });

  // 2026-12-11, the assistant answers every call. Jim, through Chris: "once it's done, it
  // just saves it as a soft lead that the AI got". Every call the assistant handled is a soft
  // lead on the soft list (Jim 12/1: "a separate rotation with the same users… should not
  // count for their normal rotation"), whatever the caller wanted.
  const softLead = () => vi.mocked(leads.createLead).mockResolvedValue({ ...lead, soft: true } as Lead);

  it.each([
    ['asked not to be called back', { noCallback: true, callbackWanted: false }, false],
    ['got their answers and is owed no call', { noCallback: false, callbackWanted: false }, false],
    ['wants to book and was promised a call', { noCallback: false, callbackWanted: true }, true],
    ['was not read by the model', {}, null],
  ])('a call the AI took from a caller who %s is a soft lead on the soft list', async (_what, read, wanted) => {
    vi.mocked(calls.upsertCallEnded).mockResolvedValue(aiRow());
    vi.mocked(extractCall).mockResolvedValue({ ...extraction, ...read } as never);
    softLead();
    vi.mocked(handOutSoftLeadSafely).mockResolvedValue(mark);
    await processCallEnd(missed, {});
    expect(vi.mocked(leads.createLead).mock.calls[0][0].soft).toBe(true);
    expect(handOutSoftLeadSafely).toHaveBeenCalledWith('lead-1');
    expect(handOutLeadSafely).not.toHaveBeenCalled();
    const sent = vi.mocked(sendAdminNotification).mock.calls[0][1]!;
    // The email is addressed to them and says whether a call is owed.
    expect([sent.owner, sent.call!.soft, sent.call!.callbackWanted]).toEqual([mark, true, wanted]);
  });

  it('a caller who said not to call back is not owed one, even if the model also said a call was wanted', async () => {
    vi.mocked(calls.upsertCallEnded).mockResolvedValue(aiRow());
    vi.mocked(extractCall).mockResolvedValue({ ...extraction, noCallback: true, callbackWanted: true } as never);
    softLead();
    await processCallEnd(missed, {});
    expect(vi.mocked(sendAdminNotification).mock.calls[0][1]!.call!.callbackWanted).toBe(false);
  });

  it('leaves a repeat caller with the person who already has them', async () => {
    vi.mocked(calls.upsertCallEnded).mockResolvedValue(aiRow());
    const held = { ...lead, ownerId: mark.id, createdAt: new Date(endedAt.getTime() - 3600_000) } as Lead;
    vi.mocked(leads.findRecentLeadByPhone).mockResolvedValue(held);
    vi.mocked(ownerOf).mockResolvedValue(mark);
    await processCallEnd(missed, {});
    expect(handOutLeadSafely).not.toHaveBeenCalled();
    expect(vi.mocked(sendAdminNotification).mock.calls[0][1]!.owner).toEqual(mark);
  });

  it('does not hand out a call a person answered', async () => {
    const r = row();
    vi.mocked(calls.getCallByPlatformId).mockResolvedValue(r);
    vi.mocked(calls.claimTranscription).mockResolvedValue(r);
    vi.mocked(calls.upsertTwilioCall).mockResolvedValue(r);
    await processTwilioCall('CA123');
    expect(handOutLeadSafely).not.toHaveBeenCalled();
    expect(vi.mocked(sendAdminNotification).mock.calls[0][1]!.owner).toBeNull();
  });

  // Jim 2026-11-27: a caller who asks for a person is rung through to the next
  // person on the rotation; "it skips them if they didn't answer the phone".
  describe('after a caller asked for a person', () => {
    const jimL = { userId: 'user-jim', name: 'Jim Lewis', number: '+18175550102' };
    const markP = { userId: mark.id, name: mark.name, number: '+18175550101' };
    const rung = (over: Record<string, unknown>) =>
      row({
        platformCallId: 'CAparent',
        answeredBy: 'ai',
        answeredByName: null,
        status: 'forwarded_to_ai',
        ringThrough: { step: 0, plan: [jimL, markP], legSid: null, callerName: null, startedAt: '', ...over },
      } as Partial<Call>);
    const aiChild = () => ({ ...aiRow(), parentCallId: 'CAparent' }) as Call;

    it('the lead is the person who took the call, and the alert says they were put through', async () => {
      vi.mocked(calls.upsertCallEnded).mockResolvedValue(aiChild());
      vi.mocked(calls.getCallByPlatformId).mockResolvedValue(
        rung({ state: 'connected', step: 1, answeredUserId: mark.id, answeredName: mark.name }),
      );
      vi.mocked(giveLeadToSafely).mockResolvedValue(mark);
      await processCallEnd(missed, {});
      expect(giveLeadToSafely).toHaveBeenCalledWith('lead-1', mark.id);
      expect(handOutLeadSafely).not.toHaveBeenCalled();
      const sent = vi.mocked(sendAdminNotification).mock.calls[0][1]!;
      expect(sent.owner).toEqual(mark);
      expect(sent.call!.putThroughTo).toBe('Mark King');
      expect(sent.call!.rangNoAnswer).toEqual(['Jim Lewis']);
    });

    // Jim 2026-12-15: the lead had gone to Kristin, the caller rang again and Trent took it.
    // "Shouldn't the next lead go to Kristin and then skip Trent?"
    describe('when the caller already had a lead with somebody else', () => {
      const kristin = { id: 'user-kristin', name: 'Kristin Mader', email: 'kristin@example.com' };
      const held = (over: Partial<Lead> = {}) =>
        ({ ...lead, ownerId: kristin.id, source: 'phone', soft: false, firstContactedAt: null, createdAt: new Date(endedAt.getTime() - 240_000), ...over }) as Lead;
      const takenByMark = () => {
        vi.mocked(calls.upsertCallEnded).mockResolvedValue(aiChild());
        vi.mocked(calls.getCallByPlatformId).mockResolvedValue(
          rung({ state: 'connected', step: 0, answeredUserId: mark.id, answeredName: mark.name }),
        );
        vi.mocked(ownerOf).mockResolvedValue(kristin);
        vi.mocked(giveLeadToSafely).mockResolvedValue(mark);
      };

      it('the lead moves to the person who took the call and the first owner gets a turn to make up', async () => {
        takenByMark();
        vi.mocked(leads.findRecentLeadByPhone).mockResolvedValue(held());
        await processCallEnd(missed, {});
        expect(giveLeadToSafely).toHaveBeenCalledWith('lead-1', mark.id, undefined, { makeUpFor: kristin.id });
        expect(handOutLeadSafely).not.toHaveBeenCalled();
        const moved = vi.mocked(leads.addLeadNote).mock.calls.map((c) => c[0]).find((n) => n.body.includes('so the lead moved'))!;
        expect(moved.authorName).toBe('AI phone agent');
        expect(moved.body).toMatch(/^Mark King took this caller's call .+, so the lead moved to them from Kristin Mader\. Kristin Mader gets the next lead ahead of the list\.$/);
        expect(vi.mocked(sendAdminNotification).mock.calls[0][1]!.owner).toEqual(mark);
      });

      it('a lead its owner has already worked stays with them, and nothing moves', async () => {
        takenByMark();
        vi.mocked(leads.findRecentLeadByPhone).mockResolvedValue(held({ firstContactedAt: new Date(endedAt.getTime() - 60_000) }));
        await processCallEnd(missed, {});
        expect(giveLeadToSafely).not.toHaveBeenCalled();
        expect(vi.mocked(sendAdminNotification).mock.calls[0][1]!.owner).toEqual(kristin);
      });

      it('a lead somebody typed in moves without a turn to make up', async () => {
        takenByMark();
        vi.mocked(leads.findRecentLeadByPhone).mockResolvedValue(held({ source: 'manual' }));
        await processCallEnd(missed, {});
        expect(giveLeadToSafely).toHaveBeenCalledWith('lead-1', mark.id, undefined, { makeUpFor: null });
        const moved = vi.mocked(leads.addLeadNote).mock.calls.map((c) => c[0]).find((n) => n.body.includes('so the lead moved'))!;
        expect(moved.body).not.toContain('gets the next lead');
      });

      it('the owner taking their own caller again changes nothing', async () => {
        takenByMark();
        vi.mocked(ownerOf).mockResolvedValue(mark);
        vi.mocked(leads.findRecentLeadByPhone).mockResolvedValue(held({ ownerId: mark.id }));
        await processCallEnd(missed, {});
        expect(giveLeadToSafely).not.toHaveBeenCalled();
      });

      it('if the move fails the lead stays where it was', async () => {
        takenByMark();
        vi.mocked(giveLeadToSafely).mockResolvedValue(null);
        vi.mocked(leads.findRecentLeadByPhone).mockResolvedValue(held());
        await processCallEnd(missed, {});
        expect(vi.mocked(sendAdminNotification).mock.calls[0][1]!.owner).toEqual(kristin);
        expect(vi.mocked(leads.addLeadNote).mock.calls.map((c) => c[0].body).some((b) => b.includes('so the lead moved'))).toBe(false);
      });
    });

    // Jim 2026-12-01: "If either of them do not answer AI call lead message goes
    // to the original first up person on rotation." Nobody is skipped any more.
    it('when nobody took it, the lead is handed out the usual way, to whoever was up', async () => {
      vi.mocked(calls.upsertCallEnded).mockResolvedValue(aiChild());
      vi.mocked(calls.getCallByPlatformId).mockResolvedValue(rung({ state: 'missed', step: 1 }));
      const jimLewis = { id: 'user-jim', name: 'Jim Lewis', email: 'jim@example.com' };
      vi.mocked(handOutLeadSafely).mockResolvedValue(jimLewis);
      await processCallEnd(missed, {});
      expect(giveLeadToSafely).not.toHaveBeenCalled();
      expect(vi.mocked(handOutLeadSafely).mock.calls[0]).toEqual(['lead-1']);
      const sent = vi.mocked(sendAdminNotification).mock.calls[0][1]!;
      expect(sent.owner).toEqual(jimLewis);
      expect(sent.call!.putThroughTo).toBeNull();
      expect(sent.call!.rangNoAnswer).toEqual(['Jim Lewis', 'Mark King']);
    });

    // A caller who asked for a person is never soft: Jim's 12/1 rule stands for them.
    it.each(['missed', 'ended', 'ringing'])('is an ordinary lead when the ring was %s', async (state) => {
      vi.mocked(calls.upsertCallEnded).mockResolvedValue(aiChild());
      vi.mocked(calls.getCallByPlatformId).mockResolvedValue(rung({ state, step: 1 }));
      vi.mocked(extractCall).mockResolvedValue({ ...extraction, noCallback: false, callbackWanted: false } as never);
      await processCallEnd(missed, {});
      expect(vi.mocked(leads.createLead).mock.calls[0][0].soft).toBe(false);
      expect(handOutSoftLeadSafely).not.toHaveBeenCalled();
    });

    it('a ring that started on its own does not make the caller one who asked', async () => {
      vi.mocked(calls.upsertCallEnded).mockResolvedValue(aiChild());
      vi.mocked(calls.getCallByPlatformId).mockResolvedValue(rung({ state: 'ended', unasked: true }));
      await processCallEnd(missed, {});
      expect(vi.mocked(leads.createLead).mock.calls[0][0].soft).toBe(true);
    });

    it('a caller who left while it rang is handed out the usual way', async () => {
      vi.mocked(calls.upsertCallEnded).mockResolvedValue(aiChild());
      vi.mocked(calls.getCallByPlatformId).mockResolvedValue(rung({ state: 'ended' }));
      vi.mocked(handOutLeadSafely).mockResolvedValue(mark);
      await processCallEnd(missed, {});
      expect(handOutLeadSafely).toHaveBeenCalledWith('lead-1');
      expect(vi.mocked(sendAdminNotification).mock.calls[0][1]!.call!.rangNoAnswer).toEqual([]);
    });

    it('the notes from the conversation with the person go to that person, not the shared inbox', async () => {
      const r = rung({ state: 'connected', step: 0, answeredUserId: 'user-jim', answeredName: 'Jim Lewis' });
      const talked = { ...r, answeredBy: 'human', answeredByName: 'Jim Lewis', status: 'answered' } as Call;
      vi.mocked(calls.getCallByPlatformId).mockResolvedValue(talked);
      vi.mocked(calls.claimTranscription).mockResolvedValue(talked);
      vi.mocked(calls.upsertTwilioCall).mockResolvedValue(talked);
      const jimOwner = { id: 'user-jim', name: 'Jim Lewis', email: 'jim@example.com' };
      vi.mocked(giveLeadToSafely).mockResolvedValue(jimOwner);
      await processTwilioCall('CAparent');
      expect(giveLeadToSafely).toHaveBeenCalledWith('lead-1', 'user-jim');
      const sent = vi.mocked(sendAdminNotification).mock.calls[0][1]!;
      expect(sent.owner).toEqual(jimOwner);
      expect(sent.call!.answeredBy).toBe('human');
      expect(sent.call!.putThroughTo).toBeNull();
    });
  });
});

// Jim 2026-11-27: he and Mark rang the line to try the assistant; it became a
// lead for Jim Lewis and chased him to call a customer who did not exist.
describe('a call from one of our own phones', () => {
  const marksCell = '+18175550111';
  const tryout = {
    platform: 'vapi' as const,
    platformCallId: 'vapi-9',
    fromNumber: marksCell,
    toNumber: '+19402917613',
    forwardedFrom: null,
    startedAt,
    endedAt,
    durationSec: 90,
    endedReason: 'customer-ended-call',
    recordingUrl: null,
    transcript: [{ role: 'user' as const, text: 'This is Blue Whatley, I want a discovery flight' }],
    platformSummary: null,
    answeredBy: 'ai' as const,
    answeredByName: null,
    parentCallId: null,
  };
  const tryoutRow = (over: Partial<Call> = {}) =>
    row({ platform: 'vapi', platformCallId: 'vapi-9', fromNumber: marksCell, answeredBy: 'ai', answeredByName: null, status: 'received', ...over });

  beforeEach(() => {
    vi.mocked(calls.upsertCallEnded).mockResolvedValue(tryoutRow());
    vi.mocked(testCallerFor).mockImplementation(async (from) => (from === marksCell ? 'Mark King' : null));
  });

  it('is kept with its summary and makes no lead, uses no turn and sends no email', async () => {
    await processCallEnd(tryout, {});
    expect(calls.finalizeCall).toHaveBeenCalledWith('call-uuid', {
      status: 'test',
      extracted: extraction,
      summary: extraction.summary,
    });
    expect(leads.createLead).not.toHaveBeenCalled();
    expect(leads.findRecentLeadByPhone).not.toHaveBeenCalled();
    expect(leads.addLeadNote).not.toHaveBeenCalled();
    expect(handOutLeadSafely).not.toHaveBeenCalled();
    expect(giveLeadToSafely).not.toHaveBeenCalled();
    expect(sendAdminNotification).not.toHaveBeenCalled();
  });

  it('uses no turn even when the caller asked for a person and somebody took it', async () => {
    vi.mocked(calls.getCallByPlatformId).mockResolvedValue(
      row({
        platformCallId: 'CA777',
        ringThrough: {
          state: 'ended',
          step: 0,
          plan: [{ userId: 'user-jim', name: 'Jim Lewis', number: '+18175550122' }],
          legSid: 'CA778',
          callerName: null,
          startedAt: startedAt.toISOString(),
          answeredUserId: 'user-jim',
          answeredName: 'Jim Lewis',
        },
      } as Partial<Call>),
    );
    vi.mocked(calls.upsertCallEnded).mockResolvedValue(tryoutRow({ parentCallId: 'CA777' }));
    await processCallEnd({ ...tryout, parentCallId: 'CA777' }, {});
    expect(giveLeadToSafely).not.toHaveBeenCalled();
    expect(leads.createLead).not.toHaveBeenCalled();
  });

  it('a hang-up is filed as a test without asking the model', async () => {
    await processCallEnd({ ...tryout, durationSec: 2, transcript: [] }, {});
    expect(extractCall).not.toHaveBeenCalled();
    expect(calls.finalizeCall).toHaveBeenCalledWith('call-uuid', { status: 'test' });
  });

  it('is still filed as a test when the summary cannot be written', async () => {
    vi.mocked(extractCall).mockRejectedValue(new Error('model down'));
    await processCallEnd(tryout, {});
    expect(calls.finalizeCall).toHaveBeenCalledWith('call-uuid', { status: 'test' });
    expect(calls.finalizeCall).not.toHaveBeenCalledWith('call-uuid', expect.objectContaining({ status: 'failed' }));
  });

  it('a second report of the same call does nothing', async () => {
    vi.mocked(calls.upsertCallEnded).mockResolvedValue(tryoutRow({ status: 'test' }));
    await processCallEnd(tryout, {});
    expect(extractCall).not.toHaveBeenCalled();
    expect(calls.finalizeCall).not.toHaveBeenCalled();
  });

  it('a call a person answered from one of our phones is a test too', async () => {
    const r = row({ fromNumber: marksCell });
    vi.mocked(calls.getCallByPlatformId).mockResolvedValue(r);
    vi.mocked(calls.claimTranscription).mockResolvedValue(r);
    await processTwilioCall('CA123');
    expect(calls.finalizeCall).toHaveBeenCalledWith('call-uuid', {
      status: 'test',
      extracted: extraction,
      summary: extraction.summary,
      transcriptionStatus: 'done',
    });
    expect(leads.createLead).not.toHaveBeenCalled();
    expect(leads.markContactedAt).not.toHaveBeenCalled();
    expect(sendAdminNotification).not.toHaveBeenCalled();
  });

  it('filed as a real call on an admin\'s word: the lead is made and handed out', async () => {
    vi.mocked(calls.upsertCallEnded).mockResolvedValue(tryoutRow({ status: 'test' }));
    await processCallEnd(tryout, {}, { real: true });
    expect(testCallerFor).not.toHaveBeenCalled();
    expect(leads.createLead).toHaveBeenCalledTimes(1);
    expect(handOutLeadSafely).toHaveBeenCalledWith('lead-1');
    expect(sendAdminNotification).toHaveBeenCalledTimes(1);
  });

  it('a customer is handled exactly as before', async () => {
    vi.mocked(calls.upsertCallEnded).mockResolvedValue(tryoutRow({ fromNumber: '+18175550142' }));
    await processCallEnd({ ...tryout, fromNumber: '+18175550142' }, {});
    expect(leads.createLead).toHaveBeenCalledTimes(1);
    expect(handOutLeadSafely).toHaveBeenCalledWith('lead-1');
  });
});

// Jim 2026-11-22: "if they hit the callback number, can we make it
// automatically write in the conversation?"
describe('a callback placed through our line', () => {
  const marksCell = '+18175550111';
  const callbackRow = (over: Partial<Call> = {}) =>
    row({
      direction: 'out',
      leadId: 'lead-7',
      fromNumber: marksCell,
      toNumber: '+18175550142',
      answeredBy: 'human',
      answeredByName: 'Mark King',
      status: 'answered',
      durationSec: 232,
      transcript: null,
      ...over,
    } as Partial<Call>);

  beforeEach(() => {
    // Mark's cell is one of our own phones: on a call that came in it would be a test.
    vi.mocked(testCallerFor).mockImplementation(async (from) => (from === marksCell ? 'Mark King' : null));
  });

  it('writes the conversation on the lead it was placed for, under the person\'s name', async () => {
    const r = callbackRow();
    vi.mocked(calls.getCallByPlatformId).mockResolvedValue(r);
    vi.mocked(calls.claimTranscription).mockResolvedValue(r);
    vi.mocked(calls.upsertTwilioCall).mockResolvedValue(
      callbackRow({ transcript: [{ role: 'user', text: 'Hello? Yes, Saturday morning works for the discovery flight.' }] }),
    );
    await processTwilioCall('CA123');

    // Our person is the parent leg on a call we placed, so the customer is the other channel.
    expect(vi.mocked(transcribeRecording).mock.calls[0][1]).toMatchObject({ callerChannel: 1 });
    expect(vi.mocked(extractCall).mock.calls[0][4]).toEqual({ kind: 'human', staffName: 'Mark King' });
    expect(leads.addLeadNote).toHaveBeenCalledTimes(1);
    expect(leads.addLeadNote).toHaveBeenCalledWith({
      leadId: 'lead-7',
      authorName: 'Mark King (phone)',
      body:
        'Called back through the GoFlyTexas line (4 min): Sarah wants a discovery flight Tuesday.\n' +
        'Booked: Discovery flight, Tuesday 3pm\n' +
        'Follow-ups: Jim to confirm Tuesday 3pm',
    });
    expect(leads.markContactedAt).toHaveBeenCalledWith('lead-7', endedAt);
    expect(calls.finalizeCall).toHaveBeenCalledWith('call-uuid', {
      status: 'processed',
      extracted: extraction,
      summary: extraction.summary,
      transcriptionStatus: 'done',
    });
  });

  it('makes no lead, hands nothing out, sends no email, and is not taken for a test call', async () => {
    const r = callbackRow({ transcript: [{ role: 'user', text: 'Hello? Yes, Saturday morning works for me.' }] });
    vi.mocked(calls.getCallByPlatformId).mockResolvedValue(r);
    vi.mocked(calls.claimTranscription).mockResolvedValue(r);
    await processTwilioCall('CA123');
    expect(leads.createLead).not.toHaveBeenCalled();
    expect(leads.findRecentLeadByPhone).not.toHaveBeenCalled();
    expect(handOutLeadSafely).not.toHaveBeenCalled();
    expect(giveLeadToSafely).not.toHaveBeenCalled();
    expect(sendAdminNotification).not.toHaveBeenCalled();
    expect(testCallerFor).not.toHaveBeenCalled();
    expect(calls.finalizeCall).not.toHaveBeenCalledWith('call-uuid', expect.objectContaining({ status: 'test' }));
  });

  it('a call that came in is still transcribed with the caller on the first channel', async () => {
    const r = row({ transcript: null });
    vi.mocked(calls.getCallByPlatformId).mockResolvedValue(r);
    vi.mocked(calls.claimTranscription).mockResolvedValue(r);
    vi.mocked(calls.upsertTwilioCall).mockResolvedValue(row());
    await processTwilioCall('CA123');
    expect(vi.mocked(transcribeRecording).mock.calls[0][1]).not.toHaveProperty('callerChannel');
  });

  it('a recording with nothing on it still leaves a note and asks the model nothing', async () => {
    const r = callbackRow({ durationSec: 3, transcript: [] });
    vi.mocked(calls.getCallByPlatformId).mockResolvedValue(r);
    vi.mocked(calls.claimTranscription).mockResolvedValue(r);
    vi.mocked(calls.upsertTwilioCall).mockResolvedValue(r);
    await processTwilioCall('CA123');
    expect(extractCall).not.toHaveBeenCalled();
    expect(vi.mocked(leads.addLeadNote).mock.calls[0][0].body).toBe(
      'Called back through the GoFlyTexas line (1 min). Nothing could be made out on the recording.',
    );
    expect(calls.finalizeCall).toHaveBeenCalledWith('call-uuid', { status: 'processed', transcriptionStatus: 'done' });
  });

  it('re-running a callback that was already filed writes no second note', async () => {
    const r = callbackRow({ status: 'processed', transcript: [{ role: 'user', text: 'Hello? Yes, Saturday morning works for me.' }] });
    vi.mocked(calls.getCallByPlatformId).mockResolvedValue(r);
    vi.mocked(calls.claimTranscription).mockResolvedValue(r);
    vi.mocked(calls.upsertTwilioCall).mockResolvedValue(r);
    await processTwilioCall('CA123', { force: true });
    expect(leads.addLeadNote).not.toHaveBeenCalled();
    expect(calls.finalizeCall).toHaveBeenCalledWith('call-uuid', expect.objectContaining({ status: 'processed' }));
  });

  it('a lead deleted since the call: the call is filed and nothing is written', async () => {
    const r = callbackRow({ leadId: null, transcript: [{ role: 'user', text: 'Hello? Yes, Saturday morning works for me.' }] });
    vi.mocked(calls.getCallByPlatformId).mockResolvedValue(r);
    vi.mocked(calls.claimTranscription).mockResolvedValue(r);
    await processTwilioCall('CA123');
    expect(leads.addLeadNote).not.toHaveBeenCalled();
    expect(leads.markContactedAt).not.toHaveBeenCalled();
  });
});

describe('processRawPayload', () => {
  it('refuses twilio and ignores unknown platforms', async () => {
    await expect(processRawPayload('twilio', {})).rejects.toThrow(/processTwilioCall/);
    expect(await processRawPayload('nope' as never, {})).toEqual({ ignored: 'unknown platform nope' });
  });
});

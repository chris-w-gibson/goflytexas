import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Call } from '@/lib/db/schema';
import {
  callbackAuthor,
  onDialDone,
  onPressedOne,
  onStaffAnswered,
  onStaffLegEnded,
  startCallback,
  type CallbackDeps,
  type CallbackStore,
} from '../voice/callbackFlow';

const now = new Date('2026-11-28T16:00:00Z');
const lead = { id: 'lead-1', phone: '817-555-0142' };
const mark = { userId: 'user-mark', name: 'Mark King', phone: '+18175550111' };

/** A stand-in for the calls table: one callback row, moved only the way the real store moves it. */
function fakeStore() {
  const rows = new Map<string, Call>();
  const notes: { leadId: string; author: string; body: string }[] = [];
  const stamps: { leadId: string; at: Date }[] = [];
  let liveAnswer = false;
  const store: CallbackStore = {
    async create(i) {
      rows.set(i.callSid, {
        platformCallId: i.callSid,
        leadId: i.leadId,
        fromNumber: i.staffPhone,
        toNumber: i.customer,
        status: 'ringing',
        answeredBy: 'human',
        answeredByName: i.staffName,
        direction: 'out',
        endedAt: null,
      } as Call);
    },
    async live() {
      return liveAnswer;
    },
    async get(sid) {
      return rows.get(sid);
    },
    async pressedOne(sid) {
      const r = rows.get(sid);
      if (!r || r.status !== 'ringing') return undefined;
      r.status = 'answered';
      return r;
    },
    async notTaken(sid, at) {
      const r = rows.get(sid);
      if (!r || r.status !== 'ringing') return false;
      Object.assign(r, { status: 'no_message', endedAt: at, endedReason: 'callback:not-taken' });
      return true;
    },
    async talked(sid, i) {
      const r = rows.get(sid);
      if (!r || r.status !== 'answered') return undefined;
      Object.assign(r, { endedAt: i.now, durationSec: i.durationSec, endedReason: 'callback:completed' });
      return r;
    },
    async missed(sid, i) {
      const r = rows.get(sid);
      if (!r || r.status !== 'answered') return undefined;
      Object.assign(r, { status: 'no_message', endedAt: i.now, endedReason: `callback:${i.end}` });
      return r;
    },
    async legEnded(sid, at) {
      const r = rows.get(sid);
      if (r && r.status === 'answered' && !r.endedAt) r.endedAt = at;
    },
    async leadName() {
      return 'Saksham Gupta';
    },
    async note(leadId, author, body) {
      notes.push({ leadId, author, body });
    },
    async contacted(leadId, at) {
      stamps.push({ leadId, at });
    },
  };
  return { store, rows, notes, stamps, setLive: (v: boolean) => (liveAnswer = v) };
}

let fake: ReturnType<typeof fakeStore>;
let createCall: ReturnType<typeof vi.fn>;
let deps: CallbackDeps;

beforeEach(() => {
  fake = fakeStore();
  createCall = vi.fn(async () => ({ sid: 'CAstaff' }));
  deps = {
    on: true,
    store: fake.store,
    twilio: { createCall, updateCall: vi.fn() } as never,
    baseUrl: 'https://www.goflytexas.com',
    from: '+19402423072',
    reserved: new Set(['+19402423072', '+19409053090']),
    now: () => now,
  };
});

describe('startCallback', () => {
  it('rings our person\'s cell from our number and nothing else', async () => {
    const r = await startCallback(deps, { lead, staff: mark });
    expect(r).toEqual({ ok: true, staffName: 'Mark King', cellEnding: '0111' });
    expect(createCall).toHaveBeenCalledTimes(1);
    expect(createCall).toHaveBeenCalledWith({
      to: '+18175550111',
      from: '+19402423072',
      url: 'https://www.goflytexas.com/api/voice/twilio/callback/connect',
      statusCallback: 'https://www.goflytexas.com/api/voice/twilio/callback/status',
      timeoutSec: 25,
    });
    expect(fake.rows.get('CAstaff')).toMatchObject({
      leadId: 'lead-1',
      fromNumber: '+18175550111',
      toNumber: '+18175550142',
      status: 'ringing',
      answeredByName: 'Mark King',
      direction: 'out',
    });
  });

  it('switched off: no call, no row, the database is not even asked', async () => {
    const live = vi.spyOn(fake.store, 'live');
    expect(await startCallback({ ...deps, on: false }, { lead, staff: mark })).toEqual({ ok: false, why: 'off' });
    expect(createCall).not.toHaveBeenCalled();
    expect(live).not.toHaveBeenCalled();
    expect(fake.rows.size).toBe(0);
  });

  it('no phone account, no cell, no customer number: nothing is dialed', async () => {
    expect(await startCallback({ ...deps, twilio: null }, { lead, staff: mark })).toEqual({ ok: false, why: 'no_line' });
    expect(await startCallback(deps, { lead, staff: { ...mark, phone: null } })).toEqual({ ok: false, why: 'no_cell' });
    expect(await startCallback(deps, { lead: { id: 'lead-1', phone: null }, staff: mark })).toEqual({ ok: false, why: 'no_customer_phone' });
    expect(await startCallback(deps, { lead, staff: null })).toEqual({ ok: false, why: 'no_person' });
    expect(createCall).not.toHaveBeenCalled();
  });

  it('a second press while the first is going dials nothing', async () => {
    fake.setLive(true);
    expect(await startCallback(deps, { lead, staff: mark })).toEqual({ ok: false, why: 'in_progress' });
    expect(createCall).not.toHaveBeenCalled();
  });

  it('says so when the phone network refuses, and leaves no row', async () => {
    createCall.mockRejectedValue(new Error('twilio Calls.json 400: 21215'));
    expect(await startCallback(deps, { lead, staff: mark })).toEqual({ ok: false, why: 'failed' });
    expect(fake.rows.size).toBe(0);
  });
});

describe('our person\'s leg', () => {
  beforeEach(async () => {
    await startCallback(deps, { lead, staff: mark });
  });

  it('says who is about to be called and waits for a 1', async () => {
    const x = await onStaffAnswered(deps, 'CAstaff');
    expect(x).toContain('GoFlyTexas callback to Saksham Gupta. Press 1 and we will ring them now.');
    expect(x).toContain('/api/voice/twilio/callback/go');
    expect(x).not.toContain('<Dial');
  });

  it('a call we did not place is told nothing was dialed', async () => {
    const x = await onStaffAnswered(deps, 'CAother');
    expect(x).toContain('Nothing was dialed.');
    expect(x).not.toContain('<Dial');
  });

  it('a 1 dials the customer from our number, once', async () => {
    const x = await onPressedOne(deps, { callSid: 'CAstaff', digits: '1' });
    expect(x).toContain('<Dial callerId="+19402423072"');
    expect(x).toContain('<Number>+18175550142</Number>');
    expect(fake.rows.get('CAstaff')!.status).toBe('answered');
    // Twilio retrying the same keypress must not dial the customer a second time.
    expect(await onPressedOne(deps, { callSid: 'CAstaff', digits: '1' })).not.toContain('<Dial');
  });

  it('any other key, or a call that is not a waiting callback, dials nobody', async () => {
    expect(await onPressedOne(deps, { callSid: 'CAstaff', digits: '2' })).not.toContain('<Dial');
    expect(fake.rows.get('CAstaff')!.status).toBe('ringing');
    expect(await onPressedOne(deps, { callSid: 'CAinbound', digits: '1' })).not.toContain('<Dial');
  });

  it('switched off between the press of the button and the press of 1: dials nobody', async () => {
    expect(await onPressedOne({ ...deps, on: false }, { callSid: 'CAstaff', digits: '1' })).not.toContain('<Dial');
    expect(fake.rows.get('CAstaff')!.status).toBe('ringing');
  });

  it('never picked up, or no 1: closed, and the lead is not touched', async () => {
    await onStaffLegEnded(deps, 'CAstaff');
    expect(fake.rows.get('CAstaff')).toMatchObject({ status: 'no_message', endedReason: 'callback:not-taken' });
    expect(fake.notes).toEqual([]);
    expect(fake.stamps).toEqual([]);
  });
});

describe('the dial to the customer', () => {
  beforeEach(async () => {
    await startCallback(deps, { lead, staff: mark });
    await onPressedOne(deps, { callSid: 'CAstaff', digits: '1' });
  });

  it('they spoke: stamped as contact at once; the row waits for its recording', async () => {
    const x = await onDialDone(deps, { callSid: 'CAstaff', dialStatus: 'completed', durationSec: 232, dialCallSid: 'CAcust' });
    expect(x).toContain('<Hangup/>');
    expect(fake.stamps).toEqual([{ leadId: 'lead-1', at: now }]);
    expect(fake.notes).toEqual([]);
    expect(fake.rows.get('CAstaff')).toMatchObject({ status: 'answered', durationSec: 232, endedReason: 'callback:completed' });
  });

  it('no answer: a note under the person\'s name, no contact stamp, and they are told', async () => {
    const x = await onDialDone(deps, { callSid: 'CAstaff', dialStatus: 'no-answer', durationSec: null, dialCallSid: null });
    expect(x).toContain('They did not pick up.');
    expect(fake.notes).toEqual([
      { leadId: 'lead-1', author: 'Mark King (phone)', body: 'Called back through the GoFlyTexas line: no answer.' },
    ]);
    expect(fake.stamps).toEqual([]);
    expect(fake.rows.get('CAstaff')).toMatchObject({ status: 'no_message', endedReason: 'callback:no_answer' });
  });

  it('a repeated report of the same miss writes one note', async () => {
    await onDialDone(deps, { callSid: 'CAstaff', dialStatus: 'busy', durationSec: null, dialCallSid: null });
    await onDialDone(deps, { callSid: 'CAstaff', dialStatus: 'busy', durationSec: null, dialCallSid: null });
    expect(fake.notes).toHaveLength(1);
  });

  it('the leg ending after a conversation leaves the row for the recording', async () => {
    await onDialDone(deps, { callSid: 'CAstaff', dialStatus: 'completed', durationSec: 60, dialCallSid: 'CAcust' });
    await onStaffLegEnded(deps, 'CAstaff');
    expect(fake.rows.get('CAstaff')!.status).toBe('answered');
  });
});

describe('callbackAuthor', () => {
  it('writes notes the way answered calls do', () => {
    expect(callbackAuthor('Mark King')).toBe('Mark King (phone)');
    expect(callbackAuthor(null)).toBe('Team (phone)');
  });
});

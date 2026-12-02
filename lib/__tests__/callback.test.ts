import { describe, expect, it } from 'vitest';
import {
  callbackAfterDialTwiml,
  callbackDialTwiml,
  callbackEnd,
  callbackMissNote,
  callbackOn,
  callbackRefusalWords,
  callbackStatusWords,
  callbackTalkNote,
  callbackWhisperLine,
  callbackWhisperTwiml,
  callbackWords,
  cellEnding,
  planCallback,
} from '../voice/callback';

const ours = new Set(['+19402423072', '+19409053090']);
const mark = { userId: 'user-mark', name: 'Mark King', phone: '817-555-0111' };
const base = { on: true, lineReady: true, leadPhone: '817-555-0142', staff: mark, reserved: ours, live: false };

describe('callbackOn', () => {
  it('is off unless the setting says on', () => {
    expect(callbackOn({})).toBe(false);
    expect(callbackOn({ VOICE_CALLBACK: 'off' })).toBe(false);
    expect(callbackOn({ VOICE_CALLBACK: 'yes' })).toBe(false);
    expect(callbackOn({ VOICE_CALLBACK: ' ON ' })).toBe(true);
  });
});

describe('planCallback', () => {
  it('rings the person\'s cell, then the customer', () => {
    expect(planCallback(base)).toEqual({
      ok: true,
      staff: { userId: 'user-mark', name: 'Mark King', phone: '+18175550111' },
      customer: '+18175550142',
    });
  });

  it('places nothing while the switch is off, whatever else is true', () => {
    expect(planCallback({ ...base, on: false })).toEqual({ ok: false, why: 'off' });
  });

  it('places nothing when the line cannot dial out', () => {
    expect(planCallback({ ...base, lineReady: false })).toEqual({ ok: false, why: 'no_line' });
  });

  it('needs a customer number that is a real phone and not one of our lines', () => {
    expect(planCallback({ ...base, leadPhone: null })).toEqual({ ok: false, why: 'no_customer_phone' });
    expect(planCallback({ ...base, leadPhone: '12345' })).toEqual({ ok: false, why: 'no_customer_phone' });
    expect(planCallback({ ...base, leadPhone: '(940) 905-3090' })).toEqual({ ok: false, why: 'no_customer_phone' });
  });

  it('needs somebody to ring, with a cell', () => {
    expect(planCallback({ ...base, staff: null })).toEqual({ ok: false, why: 'no_person' });
    expect(planCallback({ ...base, staff: { ...mark, phone: null } })).toEqual({ ok: false, why: 'no_cell' });
  });

  it('never rings one of our own lines, or the customer on both ends', () => {
    expect(planCallback({ ...base, staff: { ...mark, phone: '+19402423072' } })).toEqual({ ok: false, why: 'own_number' });
    expect(planCallback({ ...base, staff: { ...mark, phone: '817-555-0142' } })).toEqual({ ok: false, why: 'own_number' });
  });

  it('a second press while the first call is going dials nothing', () => {
    expect(planCallback({ ...base, live: true })).toEqual({ ok: false, why: 'in_progress' });
  });
});

describe('what the person is told', () => {
  it('every refusal says what to do instead, and none prints a number', () => {
    for (const why of ['off', 'no_line', 'no_customer_phone', 'no_person', 'no_cell', 'own_number', 'in_progress', 'failed'] as const) {
      const words = callbackRefusalWords(why, 'Mark King');
      expect(words.length).toBeGreaterThan(20);
      expect(words).not.toMatch(/\d{3}/);
    }
    expect(callbackRefusalWords('no_cell', 'Mark King')).toContain('No cell is saved for Mark King');
    expect(callbackRefusalWords('no_cell')).toContain('for you');
  });

  it('names the phone that will ring by its last four', () => {
    expect(cellEnding('817-555-0111')).toBe('0111');
    expect(cellEnding(null)).toBeNull();
  });
});

describe('the person\'s leg', () => {
  it('says who is about to be called', () => {
    expect(callbackWhisperLine('Saksham Gupta', '+18175550142')).toBe(
      'GoFlyTexas callback to Saksham Gupta. Press 1 and we will ring them now.',
    );
  });

  it('reads the number out when the lead has no name', () => {
    expect(callbackWhisperLine('Unknown caller', '+18175550142')).toBe(
      'GoFlyTexas callback to eight one seven, five five five, zero one four two. Press 1 and we will ring them now.',
    );
    expect(callbackWhisperLine(null, null)).toBe('GoFlyTexas callback to your lead. Press 1 and we will ring them now.');
  });

  it('waits for a 1 and dials nothing without it', () => {
    const x = callbackWhisperTwiml({ baseUrl: 'https://www.goflytexas.com/', line: 'Callback to Tom & Ann.' });
    expect(x).toContain('<Gather input="dtmf" numDigits="1" timeout="6" action="https://www.goflytexas.com/api/voice/twilio/callback/go" method="POST">');
    expect(x).toContain('Callback to Tom &amp; Ann.');
    expect(x).toContain('Nothing was dialed.');
    expect(x).not.toContain('<Dial');
    expect(x.endsWith('<Hangup/></Response>')).toBe(true);
  });

  it('dials the customer from our number, recorded on two channels', () => {
    const x = callbackDialTwiml({ baseUrl: 'https://www.goflytexas.com', customer: '+18175550142', callerId: '+19402423072' });
    expect(x).toContain('callerId="+19402423072"');
    expect(x).toContain('record="record-from-answer-dual"');
    expect(x).toContain('recordingStatusCallback="https://www.goflytexas.com/api/voice/twilio/recording"');
    expect(x).toContain('action="https://www.goflytexas.com/api/voice/twilio/callback/done"');
    expect(x).toContain('<Number>+18175550142</Number>');
  });
});

describe('how the dial ended', () => {
  it('reads Twilio\'s dial status', () => {
    expect(callbackEnd('completed')).toBe('spoke');
    expect(callbackEnd('no-answer')).toBe('no_answer');
    expect(callbackEnd('busy')).toBe('busy');
    expect(callbackEnd('failed')).toBe('failed');
    expect(callbackEnd('canceled')).toBe('failed');
    expect(callbackEnd(undefined)).toBe('failed');
  });

  it('tells the person why they were not connected', () => {
    expect(callbackAfterDialTwiml('no_answer')).toContain('They did not pick up.');
    expect(callbackAfterDialTwiml('busy')).toContain('Their line was busy.');
    expect(callbackAfterDialTwiml('failed')).toContain('The call did not go through.');
    expect(callbackAfterDialTwiml('spoke')).toBe('<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>');
  });
});

describe('what goes on the lead', () => {
  it('a try that did not connect', () => {
    expect(callbackMissNote('no_answer')).toBe('Called back through the GoFlyTexas line: no answer.');
    expect(callbackMissNote('busy')).toBe('Called back through the GoFlyTexas line: the line was busy.');
    expect(callbackMissNote('failed')).toBe('Called back through the GoFlyTexas line: the call did not go through.');
  });

  it('a conversation: length, summary, what was booked and what is owed', () => {
    expect(
      callbackTalkNote({
        durationSec: 232,
        summary: 'Saksham wants a discovery flight Saturday morning.',
        booking: 'Discovery flight, Saturday 9am',
        followUps: ['Mark to confirm the aircraft', 'Send the address'],
      }),
    ).toBe(
      'Called back through the GoFlyTexas line (4 min): Saksham wants a discovery flight Saturday morning.\n' +
        'Booked: Discovery flight, Saturday 9am\n' +
        'Follow-ups: Mark to confirm the aircraft; Send the address',
    );
  });

  it('a recording with nothing on it still leaves a note', () => {
    expect(callbackTalkNote({ durationSec: 20, summary: null })).toBe(
      'Called back through the GoFlyTexas line (1 min). Nothing could be made out on the recording.',
    );
  });

  it('says where a callback stands until it has a summary of its own', () => {
    expect(callbackStatusWords('ringing', null)).toBe("Ringing our person's cell.");
    expect(callbackStatusWords('answered', 'callback:completed')).toBe(
      'Connected. The notes follow when the recording is transcribed.',
    );
    expect(callbackStatusWords('no_message', 'callback:not-taken')).toBe(
      'Our person did not pick up or did not press 1. Nobody was dialed.',
    );
    expect(callbackStatusWords('no_message', 'callback:no_answer')).toBe('The customer did not answer.');
    expect(callbackStatusWords('no_message', 'callback:busy')).toBe("The customer's line was busy.");
    expect(callbackStatusWords('no_message', 'callback:failed')).toBe('The call to the customer did not go through.');
    expect(callbackStatusWords('processed', 'callback:completed')).toBeNull();
  });

  it('one line for the Calls page', () => {
    expect(callbackWords({ staffName: 'Mark King', toNumber: '+18175550142' })).toBe(
      'Callback by Mark King to (817) 555-0142, through our line.',
    );
    expect(callbackWords({ staffName: null, toNumber: null })).toBe('Callback by the team, through our line.');
  });
});

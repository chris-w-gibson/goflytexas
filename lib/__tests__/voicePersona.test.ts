import { describe, expect, it } from 'vitest';
import { callContextNote, VOICE_GREETING, VOICE_PERSONA, wrapUpInstruction } from '../voicePersona';
import { formatSpoken } from '../voice/phone';

// Jim 2026-11-22: a set callback time is a window the team will miss.
describe('VOICE_PERSONA', () => {
  it('tells the assistant never to ask for or agree to a callback time', () => {
    expect(VOICE_PERSONA).toContain('Never ask when they would like to be called back');
    expect(VOICE_PERSONA).not.toMatch(/ask the best day and time|best time/i);
  });
});

// 2026-12-11: the school's own number now reaches the assistant, so it answers every call.
// Jim (through Chris): it asks what they need and settles most of it; a person is rung only
// when the caller asks; a callback is not promised on every call.
describe('the assistant answers first', () => {
  it('does not open by saying the team missed the call', () => {
    expect(VOICE_GREETING).not.toMatch(/missed/i);
    expect(VOICE_GREETING).toContain("I'm the school's AI assistant");
    expect(VOICE_PERSONA).not.toContain('the team could not pick up');
    expect(VOICE_PERSONA).toContain('You answer every call to the school');
  });

  it('settles what it can itself and promises a callback only when one is wanted or needed', () => {
    expect(VOICE_PERSONA).toContain('settle it yourself wherever the reference documents let you');
    expect(VOICE_PERSONA).toContain('A callback is not part of every call.');
    expect(VOICE_PERSONA).toContain('do not press one on them and do not promise one');
    expect(VOICE_PERSONA).toContain('If no callback was agreed, ask once whether there is anything else you can help with, and do not promise a call.');
  });

  it('still rings a person only on the call details, when the caller asks', () => {
    expect(VOICE_PERSONA).toContain('If they ask for a person: when the call details say reaching a person is possible, follow those details');
  });
});

// 12/14 on the live line: the assistant quoted the glass panel planes at one ninety-five
// dollars an hour. The documents say one ninety; the wrong figure was this file's own example.
describe('prices come from the documents', () => {
  it('carries no example that reads like one of our prices', () => {
    expect(VOICE_PERSONA).not.toMatch(/ninety-five/i);
    expect(VOICE_PERSONA).not.toMatch(/glass panel planes are/i);
    expect(VOICE_PERSONA).toContain('Take every price from the documents and from nowhere else');
  });
});

describe('wrapUpInstruction', () => {
  it.each(['turns', 'time'] as const)('confirms only the callback number when out of %s', (reason) => {
    expect(wrapUpInstruction(reason)).toContain('confirm the callback number only if the caller has not confirmed it yet');
    expect(wrapUpInstruction(reason)).toContain('do not say the number again');
    expect(wrapUpInstruction(reason)).not.toMatch(/best time/i);
    expect(wrapUpInstruction(reason)).toContain('if none was agreed, do not bring one up');
  });
});

describe('how a phone number is said', () => {
  // Jim 11/25: the assistant said "two fourteen, four twelve, nine zero forty".
  it('is one digit at a time, never paired up, and only once', () => {
    expect(VOICE_PERSONA).toContain('"nine four zero, nine zero five, three zero nine zero"');
    expect(VOICE_PERSONA).toContain('Say the callback number once');
    expect(VOICE_PERSONA).not.toContain('Phone numbers as spoken digits: "nine forty');
  });

  it('hands the caller ID to the assistant already in words', () => {
    expect(callContextNote({ callerSpoken: formatSpoken('+12144129040'), turn: 2, maxTurns: 16 })).toBe(
      "[Call details: The caller's number from caller ID, written the way to say it, is two one four, four one two, nine zero four zero. This is assistant turn 2 of 16.]",
    );
  });
});

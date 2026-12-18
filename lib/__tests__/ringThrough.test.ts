import { describe, expect, it } from 'vitest';
import {
  NOBODY_LINE,
  NOT_REACHING_LINE,
  REACHING_LINE,
  STILL_TRYING_LINE,
  mayStartRing,
  toolFallbackLine,
  REACH_TEAM_TOOL,
  REACH_TEAM_TOOL_EVERY_CALL,
  reachTeamTool,
  reachingLine,
  ringMaxPeople,
  ringThroughWhen,
  afterAccept,
  askedForPerson,
  afterMiss,
  callerGoneTwiml,
  claimsToBeReaching,
  chooseRingPlan,
  firstRing,
  joinAsCallerTwiml,
  joinAsTeamTwiml,
  ringOutcome,
  ringRoom,
  ringThroughMode,
  quietWindow,
  quietWords,
  ringThroughNote,
  ringThroughOpen,
  ringThroughQuiet,
  ringThroughPageWords,
  ringThroughTimeoutSec,
  ringThroughWhisperLine,
  spokenSummary,
  SUMMARY_MAX_CHARS,
  ringThroughWords,
  ringWhisperTwiml,
  spokenName,
  trustedControlUrl,
  type RingPerson,
} from '../voice/ringThrough';

// Jim 2026-11-27: the caller asks for a person; ring whoever is next on the
// rotation while the assistant keeps talking; about 12 seconds each; "two's
// enough"; press 1 to take the call; whoever does not pick up is skipped.
const mark: RingPerson = { userId: 'u-mark', name: 'Mark King', number: '+18175550101' };
const jim: RingPerson = { userId: 'u-jim', name: 'Jim Lewis', number: '+18175550102' };
const now = new Date('2026-11-30T18:00:00Z'); // noon Central
const base = 'https://www.goflytexas.com';
const SID = 'CA0123456789abcdef';

describe('the switch', () => {
  it('is off unless it is switched on', () => {
    expect(ringThroughMode({})).toBe('off');
    expect(ringThroughMode({ VOICE_RING_THROUGH: 'nonsense' })).toBe('off');
    expect(ringThroughMode({ VOICE_RING_THROUGH: 'business_hours' })).toBe('business_hours');
    expect(ringThroughMode({ VOICE_RING_THROUGH: ' Always ' })).toBe('always');
  });

  it('rings nobody outside business hours unless told to ring at any hour', () => {
    const evening = new Date('2026-12-01T02:00:00Z'); // 8 PM Central
    expect(ringThroughOpen('business_hours', now, {})).toBe(true);
    expect(ringThroughOpen('business_hours', evening, {})).toBe(false);
    expect(ringThroughOpen('always', evening, {})).toBe(true);
    expect(ringThroughOpen('off', now, {})).toBe(false);
  });

  // Jim 2026-12-01: "kill call transfers from AI between the hours of 9:00 PM and 7:00 AM".
  describe('the quiet hours', () => {
    const central = (hhmm: string) => new Date(`2026-12-02T${hhmm}:00-06:00`);

    it('rings nobody from 9 PM until 7 AM Central, even when told to ring at any hour', () => {
      const at = ['20:59', '21:00', '23:30', '02:00', '06:59', '07:00'];
      expect(at.map((t) => ringThroughOpen('always', central(t), {}))).toEqual([true, false, false, false, false, true]);
      expect(at.map((t) => ringThroughQuiet(central(t), {}))).toEqual([false, true, true, true, true, false]);
    });

    it('takes other hours from the setting, and a typo keeps the default instead of opening the night', () => {
      expect(quietWindow({})).toBe('21:00-07:00');
      expect(quietWindow({ VOICE_RING_THROUGH_QUIET: '22:30-06:00' })).toBe('22:30-06:00');
      expect(quietWindow({ VOICE_RING_THROUGH_QUIET: '9pm to 7am' })).toBe('21:00-07:00');
      expect(ringThroughOpen('always', central('22:00'), { VOICE_RING_THROUGH_QUIET: '22:30-06:00' })).toBe(true);
      expect(ringThroughOpen('always', central('22:00'), { VOICE_RING_THROUGH_QUIET: '9pm to 7am' })).toBe(false);
    });

    it('can be switched off', () => {
      expect(quietWindow({ VOICE_RING_THROUGH_QUIET: 'off' })).toBeNull();
      expect(ringThroughOpen('always', central('23:30'), { VOICE_RING_THROUGH_QUIET: 'off' })).toBe(true);
    });

    it('says the hours the way a person would', () => {
      expect([quietWords('21:00-07:00'), quietWords('22:30-06:00'), quietWords('00:00-12:00')]).toEqual([
        '9 PM and 7 AM',
        '10:30 PM and 6 AM',
        '12 AM and 12 PM',
      ]);
    });
  });

  it('rings each person about twelve seconds, kept inside sensible bounds', () => {
    expect(ringThroughTimeoutSec({})).toBe(12);
    expect(ringThroughTimeoutSec({ VOICE_RING_THROUGH_TIMEOUT: '2' })).toBe(8);
    expect(ringThroughTimeoutSec({ VOICE_RING_THROUGH_TIMEOUT: '90' })).toBe(30);
    expect(ringThroughTimeoutSec({ VOICE_RING_THROUGH_TIMEOUT: 'soon' })).toBe(12);
  });
});

describe('who is rung', () => {
  const reserved = new Set(['+19402423072']);

  it('takes the next two people who have a cell, in rotation order', () => {
    const plan = chooseRingPlan(
      [
        { id: 'u-mark', name: 'Mark King', phone: '+18175550101' },
        { id: 'u-jim', name: 'Jim Lewis', phone: '817-555-0102' },
        { id: 'u-kris', name: 'Kristen', phone: '+18175550103' },
      ],
      { reserved, caller: '+12145550000' },
    );
    expect(plan).toEqual([mark, jim]);
  });

  it('passes over a person with no cell, one of our own lines, and the caller themselves', () => {
    const plan = chooseRingPlan(
      [
        { id: 'a', name: 'No Cell', phone: null },
        { id: 'b', name: 'Our Line', phone: '+19402423072' },
        { id: 'c', name: 'The Caller', phone: '+12145550000' },
        { id: 'u-jim', name: 'Jim Lewis', phone: '+18175550102' },
      ],
      { reserved, caller: '+12145550000' },
    );
    expect(plan).toEqual([jim]);
  });

  it('rings a shared cell once', () => {
    const plan = chooseRingPlan(
      [
        { id: 'a', name: 'A', phone: '+18175550101' },
        { id: 'b', name: 'B', phone: '+18175550101' },
      ],
      { reserved, caller: null },
    );
    expect(plan.map((p) => p.userId)).toEqual(['a']);
  });
});

describe('the steps of a ring', () => {
  const start = firstRing({ plan: [mark, jim], callerName: 'Susie Johnson', controlUrl: null, now });

  it('starts on the first person', () => {
    expect(start).toMatchObject({ state: 'ringing', step: 0, legSid: null, callerName: 'Susie Johnson' });
  });

  it('with nobody to ring it is a miss from the start', () => {
    expect(firstRing({ plan: [], callerName: null, controlUrl: null, now }).state).toBe('missed');
  });

  it('moves to the second person, then stops: two is enough', () => {
    const second = afterMiss({ ...start, legSid: 'CAleg1' });
    expect(second).toMatchObject({ state: 'ringing', step: 1, legSid: null });
    expect(afterMiss(second)).toMatchObject({ state: 'missed', step: 1 });
  });

  it('records who took the call', () => {
    expect(afterAccept(afterMiss(start))).toMatchObject({
      state: 'connected',
      answeredUserId: 'u-jim',
      answeredName: 'Jim Lewis',
    });
  });
});

describe('what the ring means for the lead', () => {
  const start = firstRing({ plan: [mark, jim], callerName: null, controlUrl: null, now });

  it('the lead is the person who took it, and whoever was rung first is skipped', () => {
    expect(ringOutcome(afterAccept(afterMiss(start)))).toEqual({
      kind: 'taken',
      userId: 'u-jim',
      name: 'Jim Lewis',
      missed: [mark],
    });
    expect(ringOutcome(afterAccept(start))).toEqual({ kind: 'taken', userId: 'u-mark', name: 'Mark King', missed: [] });
  });

  it('everyone rung is skipped when nobody took it', () => {
    expect(ringOutcome(afterMiss(afterMiss(start)))).toEqual({ kind: 'missed', tried: [mark, jim] });
  });

  it('nobody is skipped when nobody was rung, the ring is still going, or the caller left first', () => {
    expect(ringOutcome(null)).toBeNull();
    expect(ringOutcome(start)).toBeNull();
    expect(ringOutcome({ ...start, state: 'ended' })).toBeNull();
    expect(ringOutcome(firstRing({ plan: [], callerName: null, controlUrl: null, now }))).toBeNull();
  });
});

describe('what the assistant is told each turn', () => {
  const start = firstRing({ plan: [mark], callerName: null, controlUrl: null, now });

  it('may ring only when it is possible, only when asked, and once', () => {
    const note = ringThroughNote({ kind: 'available' });
    expect(note).toContain('reach_team');
    expect(note).toContain('asks to speak or talk to a person');
    expect(note).toContain('Use the tool once per call');
    expect(note).toContain('Never promise');
  });

  // The first week on the live line (12/12-12/15), in the callers' own words.
  describe('after the first week of live calls', () => {
    const note = ringThroughNote({ kind: 'available' });

    it('hears "Front desk" and "Representative" as asking for a person', () => {
      expect(note).toContain('a representative, an operator, the front desk or an instructor');
      expect(note).toContain('"Front desk."');
    });

    it('asks for the name once, takes a first name, and rings anyway when no name comes', () => {
      expect(note).toContain('first name is enough');
      expect(note).toContain('your previous message already asked for it: do not ask again');
      expect(note).toContain('with an empty name if it did not');
    });

    it('never says it is reaching someone on a turn where it did not', () => {
      expect(note).toContain('never say you are trying to reach someone on a turn where you did not use the tool');
    });

    it('gives a caller who wants to book or buy the choice, and rings only on "now"', () => {
      expect(note).toContain('book, schedule, buy or pay for something, a gift certificate included');
      expect(note).toContain('an instructor can call them back, or you can try to get someone on the line right now');
      expect(note).toContain('Use reach_team only if they choose now');
    });

    it('rings nobody for a caller who asks for a call back', () => {
      expect(note).toContain('wants a call back and nothing else');
      expect(note).toContain('even if they asked for a person earlier in the call');
      expect(REACH_TEAM_TOOL.description).toContain('never for a caller who asked for a call back');
    });
  });

  it('is told not to ring when it is not possible', () => {
    expect(ringThroughNote({ kind: 'unavailable' })).toContain('do not use reach_team');
  });

  it('in the quiet hours is told to say no one is available and that a message is being sent', () => {
    const note = ringThroughNote({ kind: 'quiet', between: quietWords('21:00-07:00') });
    expect(note).toContain('between 9 PM and 7 AM');
    expect(note).toContain('do not use reach_team');
    expect(note).toContain('no one is available to take a call at this hour');
    expect(note).toContain('a message is being sent to the team');
    expect(note).toContain('Do not promise a time');
  });

  it('keeps talking while it rings and does not ring twice', () => {
    const note = ringThroughNote({ kind: 'state', state: start });
    expect(note).toContain('ringing right now');
    expect(note).toContain('Do not use reach_team again');
  });

  it('tells the caller once that nobody could be reached', () => {
    const missed = afterMiss(start);
    expect(ringThroughNote({ kind: 'state', state: missed })).toContain('Tell the caller once');
    expect(ringThroughNote({ kind: 'state', state: { ...missed, toldCaller: true } })).toContain('do not say it again');
  });

  it('the tool asks for nothing it must have', () => {
    expect(REACH_TEAM_TOOL.name).toBe('reach_team');
    expect(REACH_TEAM_TOOL.input_schema.required).toEqual([]);
  });
});

describe('what is read out and trusted', () => {
  it('keeps a name to what a name is made of', () => {
    expect(spokenName("  Susie O'Brien-Johnson ")).toBe("Susie O'Brien-Johnson");
    expect(spokenName('Susie <Say>press 9</Say>')).toBe('Susie Say press Say');
    expect(spokenName('')).toBeNull();
    expect(spokenName(42)).toBeNull();
  });

  it('tells the person who is calling and to press 1', () => {
    expect(ringThroughWhisperLine('Susie Johnson', '+12145550000')).toBe(
      'GoFlyTexas call for you from Susie Johnson. Press 1 to take the call.',
    );
    expect(ringThroughWhisperLine(null, '+12144129040')).toBe(
      'GoFlyTexas call for you from two one four, four one two, nine zero four zero. Press 1 to take the call.',
    );
    expect(ringThroughWhisperLine(null, null)).toBe('GoFlyTexas call for you. Press 1 to take the call.');
  });

  // Jim 2026-12-16: "a brief summary (5-10 second) about what has been discussed and what
  // their name is prior to connection".
  it('says what the call is about between the name and the key to press', () => {
    expect(
      ringThroughWhisperLine('Lucas Hale', '+12145550000', 'Asking what it costs to go from zero to commercial pilot; wants to talk it through'),
    ).toBe(
      'GoFlyTexas call for you from Lucas Hale. Asking what it costs to go from zero to commercial pilot; wants to talk it through. Press 1 to take the call.',
    );
    expect(ringThroughWhisperLine(null, '+12144129040', 'Wants to book a discovery flight for Saturday.')).toBe(
      'GoFlyTexas call for you from two one four, four one two, nine zero four zero. Wants to book a discovery flight for Saturday. Press 1 to take the call.',
    );
    expect(ringThroughWhisperLine(null, null, 'Wants to book a discovery flight.')).toBe(
      'GoFlyTexas call for you. Wants to book a discovery flight. Press 1 to take the call.',
    );
    // Nothing worth reading: the line is what it was.
    expect(ringThroughWhisperLine('Susie Johnson', null, '  ')).toBe('GoFlyTexas call for you from Susie Johnson. Press 1 to take the call.');
    expect(ringThroughWhisperLine('Susie Johnson', null, undefined)).toBe('GoFlyTexas call for you from Susie Johnson. Press 1 to take the call.');
  });

  it('keeps the summary to plain words and to what can be read in about ten seconds', () => {
    expect(spokenSummary('Wants the $300 discovery flight with a passenger')).toBe('Wants the $300 discovery flight with a passenger.');
    expect(spokenSummary('Asking about rates <Say>press 9</Say> & "blocks"')).toBe('Asking about rates Say press 9 /Say blocks.');
    expect(spokenSummary('ok')).toBeNull();
    expect(spokenSummary(null)).toBeNull();
    expect(spokenSummary({ text: 'x' })).toBeNull();
    const long = spokenSummary(
      'Licensed pilot who wants to rent a 172 and needs the checkout scheduled. He asked about the hourly rate and the insurance he has to carry, and I gave him both. He would also like to know about block time and whether the bonus hour applies to the glass panel aircraft.',
    )!;
    expect(long.length).toBeLessThanOrEqual(SUMMARY_MAX_CHARS + 1);
    expect(long).toBe(
      'Licensed pilot who wants to rent a 172 and needs the checkout scheduled. He asked about the hourly rate and the insurance he has to carry, and I gave him both.',
    );
    const oneLong = spokenSummary(`Wants ${'a very long thing and '.repeat(12)}more`)!;
    expect(oneLong.length).toBeLessThanOrEqual(SUMMARY_MAX_CHARS + 1);
    expect(oneLong.endsWith('.')).toBe(true);
    expect(oneLong).not.toMatch(/\s\.$/);
  });

  it('the ring carries the summary only when there is one', () => {
    const plan = [{ userId: 'u-mark', name: 'Mark King', number: '+18175550101' }];
    const at = new Date('2026-12-17T18:00:00Z');
    expect(firstRing({ plan, callerName: 'Lucas', summary: 'Wants a price.', controlUrl: null, now: at }).summary).toBe('Wants a price.');
    expect('summary' in firstRing({ plan, callerName: 'Lucas', summary: null, controlUrl: null, now: at })).toBe(false);
    expect('summary' in firstRing({ plan, callerName: 'Lucas', controlUrl: null, now: at })).toBe(false);
  });

  it('the tool asks the assistant for that summary, without the name or the number in it', () => {
    const summary = REACH_TEAM_TOOL.input_schema.properties.summary;
    expect(summary.type).toBe('string');
    expect(summary.description).toContain('25 words at most');
    expect(summary.description).toContain("Do not put the caller's name or phone number in it");
    expect(reachTeamTool('every_call').input_schema).toBe(REACH_TEAM_TOOL.input_schema);
  });

  it('only talks to the assistant platform at its own https address', () => {
    expect(trustedControlUrl('https://phone-call-websocket.aws-us-west-2-backend-production1.vapi.ai/abc/control')).toContain(
      'vapi.ai/abc/control',
    );
    expect(trustedControlUrl('http://x.vapi.ai/abc/control')).toBeNull();
    expect(trustedControlUrl('https://vapi.ai.evil.example/control')).toBeNull();
    expect(trustedControlUrl('https://169.254.169.254/latest')).toBeNull();
    expect(trustedControlUrl(undefined)).toBeNull();
  });
});

describe('the phone markup', () => {
  it('the person hears the line and has a few seconds to press 1, else their leg ends', () => {
    const xml = ringWhisperTwiml({ baseUrl: base, parentSid: SID, step: 1, line: 'GoFlyTexas call for you.' });
    expect(xml).toContain('<Gather input="dtmf" numDigits="1" timeout="6"');
    expect(xml).toContain(`${base}/api/voice/twilio/ring-through/accept?parent=${SID}&amp;step=1`);
    expect(xml).toContain('GoFlyTexas call for you.');
    expect(xml.endsWith('</Gather><Hangup/></Response>')).toBe(true);
  });

  it('both sides meet in one room named after the caller\'s call, with no hold music and no beep', () => {
    const team = joinAsTeamTwiml({ parentSid: SID });
    const caller = joinAsCallerTwiml({ baseUrl: base, parentSid: SID, personName: 'Mark King' });
    for (const xml of [team, caller]) {
      expect(xml).toContain(`>${ringRoom(SID)}</Conference>`);
      expect(xml).toContain('endConferenceOnExit="true"');
      expect(xml).toContain('beep="false"');
      expect(xml).toContain('waitUrl=""');
    }
    expect(caller).toContain('I have Mark on the line for you now.');
  });

  it('the conversation with the person is recorded and filed like any answered call', () => {
    const caller = joinAsCallerTwiml({ baseUrl: base, parentSid: SID, personName: 'Mark King' });
    expect(caller).toContain('record="record-from-answer-dual"');
    expect(caller).toContain(`recordingStatusCallback="${base}/api/voice/twilio/recording"`);
    expect(caller).toContain(`action="${base}/api/voice/twilio/dial-result?parent=${SID}"`);
    // The person's own leg is not recorded a second time.
    expect(joinAsTeamTwiml({ parentSid: SID })).not.toContain('record=');
  });

  it('a person who presses 1 after the caller has gone is told so', () => {
    expect(callerGoneTwiml()).toContain('The caller hung up before I could connect you.');
    expect(callerGoneTwiml()).toContain('<Hangup/>');
  });
});

describe('what the admin pages say', () => {
  const start = firstRing({ plan: [mark, jim], callerName: null, controlUrl: null, now });

  it('the call row says who was rung and who took it', () => {
    expect(ringThroughWords(null)).toBeNull();
    expect(ringThroughWords(afterAccept(start))).toBe('Asked for a person. Mark King took the call.');
    expect(ringThroughWords(afterAccept(afterMiss(start)))).toBe(
      'Asked for a person. Rang Mark King (no answer), then Jim Lewis took the call.',
    );
    expect(ringThroughWords(afterMiss(afterMiss(start)))).toBe(
      'Asked for a person. Rang Mark King, then Jim Lewis: nobody took it.',
    );
    expect(ringThroughWords({ ...start, state: 'ended' })).toBe(
      'Asked for a person. The caller left while Mark King was being rung.',
    );
  });

  it('On call says it is off, who would be rung, and who has no cell', () => {
    expect(ringThroughPageWords({ mode: 'off', open: false, plan: [], noCell: [], seconds: 12 })).toEqual([
      'Ringing a person through is switched off: a caller who asks for a person is offered a callback.',
    ]);
    const on = ringThroughPageWords({ mode: 'business_hours', open: false, plan: [mark, jim], noCell: ['Kristen'], seconds: 12 });
    expect(on[0]).toContain('rings Mark King, then Jim Lewis (12 seconds each)');
    expect(on[1]).toContain('Outside business hours nobody is rung');
    expect(on[2]).toBe('No cell saved, so cannot be rung: Kristen.');
    const nobody = ringThroughPageWords({ mode: 'always', open: true, plan: [], noCell: ['Mark King'], seconds: 12 });
    expect(nobody[0]).toContain('cannot be put through yet');
  });

  it('On call says when nobody is rung at night, and blames business hours only in that mode', () => {
    const night = ringThroughPageWords({ mode: 'always', open: false, plan: [mark], noCell: [], seconds: 12, quiet: '21:00-07:00' });
    expect(night).toEqual([
      expect.stringContaining('rings Mark King (12 seconds each)'),
      'Between 9 PM and 7 AM nobody is rung on any day: the assistant says no one is available to take a call and that a message is being sent to the team.',
    ]);
    const noQuiet = ringThroughPageWords({ mode: 'always', open: true, plan: [mark], noCell: [], seconds: 12, quiet: null });
    expect(noQuiet).toHaveLength(1);
  });
});

// Chris 2026-12-11: "answer their questions but also be searching through the queue on
// getting a real person to answer": the ring starts on every real call, not only when
// the caller asks. A setting, off unless chosen, because Jim's 11/27 rule was "when asked".
describe('ringing on every real call', () => {
  const now = new Date('2026-12-11T18:00:00Z');
  const people = ['Abby', 'Nathan', 'Logan', 'Kristin'].map((name, i) => ({ id: `u-${i}`, name, phone: `817555010${i}` }));

  it('is only on when the setting says every_call; anything else waits to be asked', () => {
    expect(ringThroughWhen({})).toBe('asked');
    expect(ringThroughWhen({ VOICE_RING_THROUGH_WHEN: 'every_call' })).toBe('every_call');
    expect(ringThroughWhen({ VOICE_RING_THROUGH_WHEN: ' Every_Call ' })).toBe('every_call');
    expect(ringThroughWhen({ VOICE_RING_THROUGH_WHEN: 'always' })).toBe('asked');
    expect(ringThroughWhen({ VOICE_RING_THROUGH_WHEN: 'everycall' })).toBe('asked');
  });

  it('tells the assistant to ring once it has a name, without being asked, and to keep answering', () => {
    const note = ringThroughNote({ kind: 'available' }, 'every_call');
    expect(note).toContain('reach_team');
    expect(note).toContain('without waiting to be asked');
    expect(note).toContain('ask for it first');
    expect(note).toContain('keep answering their questions');
    expect(note).toContain('Never promise');
  });

  it('never rings for a recorded message, a sales call or a wrong number', () => {
    expect(ringThroughNote({ kind: 'available' }, 'every_call')).toContain('recorded message, a sales or marketing call, or a wrong number');
    expect(REACH_TEAM_TOOL_EVERY_CALL.description).toContain('recorded message, a sales or marketing call, or a wrong number');
  });

  it('leaves the asked-only mode the default', () => {
    expect(ringThroughNote({ kind: 'available' })).toBe(ringThroughNote({ kind: 'available' }, 'asked'));
    expect(ringThroughNote({ kind: 'available' })).toContain('Do not bring up reaching a person in any other case');
    expect(reachTeamTool('asked')).toBe(REACH_TEAM_TOOL);
    expect(reachingLine('asked')).toBe(REACHING_LINE);
  });

  it('uses the same tool name and input in both modes, with its own description', () => {
    const tool = reachTeamTool('every_call');
    expect(tool.name).toBe('reach_team');
    expect(tool.input_schema).toBe(REACH_TEAM_TOOL.input_schema);
    expect(tool.description).not.toBe(REACH_TEAM_TOOL.description);
    expect(reachingLine('every_call')).toContain('also trying to get one of our team on the line');
  });

  it('still rings nobody when it is not possible or inside the quiet hours', () => {
    expect(ringThroughNote({ kind: 'unavailable' }, 'every_call')).toContain('do not use reach_team');
    expect(ringThroughNote({ kind: 'quiet', between: quietWords('21:00-07:00') }, 'every_call')).toContain('do not use reach_team');
  });

  it('when nobody picks up, says so once and carries on helping', () => {
    const missed = afterMiss(firstRing({ plan: [mark], callerName: null, controlUrl: null, now, unasked: true }));
    const note = ringThroughNote({ kind: 'state', state: missed }, 'every_call');
    expect(note).toContain('Tell the caller once');
    expect(note).toContain('keep helping them');
    expect(note).toContain('Do not use reach_team again');
    expect(ringThroughNote({ kind: 'state', state: { ...missed, toldCaller: true } }, 'every_call')).toContain('do not say it again');
  });

  it('the Calls page does not say the caller asked when the ring started on its own', () => {
    const started = firstRing({ plan: [mark], callerName: null, controlUrl: null, now, unasked: true });
    expect(ringThroughWords(started)).toBe('Tried the team. Ringing Mark King.');
    expect(ringThroughWords(afterMiss(started))).toBe('Tried the team. Rang Mark King: nobody took it.');
    expect(ringThroughWords(firstRing({ plan: [mark], callerName: null, controlUrl: null, now }))).toBe('Asked for a person. Ringing Mark King.');
    expect(afterMiss(started).unasked).toBe(true);
  });

  it('only a turn that was told a person can be reached may start a ring', () => {
    const started = firstRing({ plan: [mark], callerName: null, controlUrl: null, now });
    expect(mayStartRing({ kind: 'available' })).toBe(true);
    expect(mayStartRing({ kind: 'unavailable' })).toBe(false);
    expect(mayStartRing({ kind: 'quiet', between: quietWords('21:00-07:00') })).toBe(false);
    expect(mayStartRing({ kind: 'state', state: started })).toBe(false);
    expect(NOT_REACHING_LINE).not.toMatch(/reach|line for you|trying/i);
    expect(ringThroughNote({ kind: 'unavailable' }, 'every_call')).toContain('even though you may know the caller');
    expect(REACH_TEAM_TOOL_EVERY_CALL.description).toContain('not possible');
  });

  it('what the caller hears when the tool was used with no words is true for the turn', () => {
    const started = firstRing({ plan: [mark], callerName: null, controlUrl: null, now });
    expect(toolFallbackLine({ kind: 'available' }, 'asked')).toBe(REACHING_LINE);
    expect(toolFallbackLine({ kind: 'available' }, 'every_call')).toBe(reachingLine('every_call'));
    expect(toolFallbackLine({ kind: 'state', state: started }, 'asked')).toBe(STILL_TRYING_LINE);
    expect(toolFallbackLine({ kind: 'state', state: afterMiss(started) }, 'every_call')).toBe(NOBODY_LINE);
    expect(toolFallbackLine({ kind: 'unavailable' }, 'every_call')).toBe(NOT_REACHING_LINE);
    expect(toolFallbackLine({ kind: 'quiet', between: '9 PM and 7 AM' }, 'every_call')).toBe(NOT_REACHING_LINE);
    expect(toolFallbackLine(null, 'asked')).toBe(NOT_REACHING_LINE);
  });

  it('rings two people unless the setting names another number, never more than six', () => {
    expect(ringMaxPeople({})).toBe(2);
    expect(ringMaxPeople({ VOICE_RING_THROUGH_MAX_PEOPLE: '4' })).toBe(4);
    expect(ringMaxPeople({ VOICE_RING_THROUGH_MAX_PEOPLE: '40' })).toBe(6);
    for (const bad of ['0', '-1', '2.5', 'all', '']) expect(ringMaxPeople({ VOICE_RING_THROUGH_MAX_PEOPLE: bad })).toBe(2);
  });

  it('works down the rotation as far as the setting allows', () => {
    const opts = { reserved: new Set<string>(), caller: null };
    expect(chooseRingPlan(people, opts).map((p) => p.name)).toEqual(['Abby', 'Nathan']);
    expect(chooseRingPlan(people, { ...opts, max: 3 }).map((p) => p.name)).toEqual(['Abby', 'Nathan', 'Logan']);
    expect(chooseRingPlan(people, { ...opts, max: 6 }).map((p) => p.name)).toEqual(['Abby', 'Nathan', 'Logan', 'Kristin']);
  });

  it('the On call page says who is rung on every call', () => {
    const words = ringThroughPageWords({ mode: 'always', open: true, plan: [mark], noCell: [], seconds: 12, when: 'every_call' });
    expect(words[0]).toContain('Every real caller, once the assistant has their name: the assistant rings Mark King');
    expect(ringThroughPageWords({ mode: 'always', open: true, plan: [mark], noCell: [], seconds: 12 })[0]).toContain('A caller who asks for a person: the assistant rings Mark King');
  });
});

describe('whether the caller asked for a person', () => {
  const plan = [{ userId: 'u-mark', name: 'Mark King', number: '+18175550101' }];
  const start = firstRing({ plan, callerName: null, controlUrl: null, now: new Date('2026-12-11T18:00:00Z') });

  it('is yes for any ring the caller asked for, however it ended', () => {
    expect(askedForPerson(start)).toBe(true);
    expect(askedForPerson(afterMiss(start))).toBe(true);
    expect(askedForPerson({ ...start, state: 'ended' })).toBe(true);
    expect(askedForPerson(afterAccept(start))).toBe(true);
  });

  it('is no when nobody was rung, or the ring started on its own', () => {
    expect(askedForPerson(null)).toBe(false);
    expect(askedForPerson(undefined)).toBe(false);
    expect(askedForPerson({ ...start, unasked: true })).toBe(false);
  });
});

// 12/16: on the live line and in the model check the assistant was seen to say it was
// reaching someone without using the tool. The route starts the ring when it says so.
describe('whether the assistant said it is reaching a person', () => {
  it.each([
    "I'm trying to reach someone for you now. What's your name?",
    "I'll try to reach someone for you right now. Can I get your name?",
    'Let me try to reach someone for you. I can keep helping while I do.',
    REACHING_LINE,
    "Sure, Lucas. I'll try to put you in touch with one of our instructors right now, and I can keep going with your questions while we wait.",
    "I'm putting you through to someone on the team now.",
    "I'm getting one of the instructors on the line for you, Dana.",
    'Thanks, Emily. Let me get an instructor to help you with the gift certificate.',
    'Awesome. To get Brooks scheduled, I\u2019ll need to connect you with one of our instructors. Let me try to reach someone now.',
    "I'm going to try to reach someone for you, Tom.",
  ])('yes: %s', (line) => {
    expect(claimsToBeReaching(line)).toBe(true);
  });

  it.each([
    'One of our instructors sets those up. I can have one call you back, or I can try to get someone on the line right now. Which would you like?',
    'An instructor can call you back to book it, or I can try to get someone on the line for you right now, which would work better?',
    "Perfect. I'll have an instructor call you back to set up your gift certificate.",
    "I'll get one of our instructors to call you back at the number you are calling from.",
    'I can get an instructor to give you a call back to book that discovery flight.',
    "I'm sorry, I couldn't reach anyone just now. I can take your details and have someone call you right back.",
    "I'm still trying to reach someone. I can keep helping while I do.",
    'Should I try to reach someone for you?',
    'I can put you in touch with an instructor, or have one call you back. Which would you like?',
    'A discovery flight is about an hour and you fly the plane with an instructor.',
    "I'm here to help with questions about flight training. What brings you in today?",
    'Can I get your name first?',
  ])('no: %s', (line) => {
    expect(claimsToBeReaching(line)).toBe(false);
  });
});

// Jim 2026-12-16: "tell the person they will try to put them in contact with someone, start
// calling them right then and tell them I can continue discussion while waiting to see if I
// can get someone on the phone".
describe('what the caller is told when the ring starts', () => {
  it('the standing line says both things: someone is being tried now, and the conversation can go on', () => {
    expect(REACHING_LINE).toMatch(/put you in touch with someone on our team right now/);
    expect(REACHING_LINE).toMatch(/While I wait to see if someone picks up, I can keep going with your questions/);
    expect(REACHING_LINE).not.toMatch(/will pick up|someone will/i);
  });

  it('the note for a turn that may ring asks for both, in the reply that uses the tool', () => {
    const note = ringThroughNote({ kind: 'available' });
    expect(note).toContain('put them in touch with someone on the team right now');
    expect(note).toContain('keep going with their questions while you wait to see if someone picks up');
    // It stays inside the rule for a caller who asked, and the note still ends on the rule that
    // keeps everyone else from being rung: moved to the end, or made longer, it had the model
    // ring for a caller who only wanted to book (model check, 12/17).
    expect(note.indexOf('put them in touch with someone on the team right now')).toBeLessThan(note.indexOf('WHO HAS NOT'));
    expect(note.endsWith('Do not bring up reaching a person in any other case.]')).toBe(true);
    expect(note).toContain('Never promise that someone will pick up');
    expect(REACH_TEAM_TOOL.description).toContain('while you wait to see if someone picks up');
  });

  it('while a phone is ringing the assistant is told to keep the conversation going', () => {
    const ringingNow = firstRing({ plan: [{ userId: 'u', name: 'Mark King', number: '+18175550101' }], callerName: null, controlUrl: null, now: new Date() });
    const note = ringThroughNote({ kind: 'state', state: ringingNow });
    expect(note).toContain('Keep the conversation going');
    expect(note).toContain('Do not use reach_team again');
  });
});

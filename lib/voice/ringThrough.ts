import { formatSpoken, toE164 } from './phone';
import { escapeXml, isBusinessHours, routeUrl, safeQuery, say, twiml, type Env } from './twilio';

/**
 * Ringing a person through from inside an AI call (Jim 2026-11-27): the
 * assistant answers every call; when the caller asks for a person, the next
 * person on the lead rotation is rung on their cell while the assistant keeps
 * talking. About twelve seconds each, two people at most ("two's enough"),
 * and the person presses 1 to take the call. Since 2026-12-01 somebody who
 * does not pick up keeps their turn, and whoever takes a call out of turn is
 * passed over once (`lib/rotation.ts`, `afterTakenCall`).
 *
 * Pure rules, wording and TwiML. No DB, no network, no Next.js.
 */

export type RingThroughMode = 'off' | 'business_hours' | 'always';

const MODES: RingThroughMode[] = ['off', 'business_hours', 'always'];

/** Off unless switched on: nobody's cell rings until this has taken a real test call. */
export function ringThroughMode(env: Env = process.env): RingThroughMode {
  const v = (env.VOICE_RING_THROUGH ?? 'off').trim().toLowerCase() as RingThroughMode;
  return MODES.includes(v) ? v : 'off';
}

/**
 * The hours in which nobody's cell is rung, whatever the mode (Jim 2026-12-01:
 * "kill call transfers from AI between the hours of 9:00 PM and 7:00 AM").
 */
export const DEFAULT_QUIET_HOURS = '21:00-07:00';

const WINDOW = /^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$/;

/**
 * The quiet window in force, or null when it is switched off
 * (`VOICE_RING_THROUGH_QUIET=off`). A value that is not a window falls back to
 * the default: a typo must never open the night.
 */
export function quietWindow(env: Env = process.env): string | null {
  const v = (env.VOICE_RING_THROUGH_QUIET ?? '').trim().toLowerCase();
  if (v === 'off') return null;
  return WINDOW.test(v) ? v : DEFAULT_QUIET_HOURS;
}

/** Is it inside the quiet window right now (Central, like the business hours)? */
export function ringThroughQuiet(now: Date, env: Env = process.env): boolean {
  const window = quietWindow(env);
  return window !== null && isBusinessHours(now, env.VOICE_TZ ?? 'America/Chicago', window);
}

/** "9 PM and 7 AM" from "21:00-07:00": how the assistant and the On call page say the window. */
export function quietWords(window: string): string {
  const m = WINDOW.exec(window.trim()) ?? WINDOW.exec(DEFAULT_QUIET_HOURS)!;
  const clock = (hour: number, minute: string) =>
    `${hour % 12 === 0 ? 12 : hour % 12}${minute === '00' ? '' : `:${minute}`} ${hour % 24 < 12 ? 'AM' : 'PM'}`;
  return `${clock(Number(m[1]), m[2])} and ${clock(Number(m[3]), m[4])}`;
}

/** May a person be rung at this moment? */
export function ringThroughOpen(mode: RingThroughMode, now: Date, env: Env = process.env): boolean {
  if (mode === 'off' || ringThroughQuiet(now, env)) return false;
  if (mode === 'always') return true;
  if (mode !== 'business_hours') return false;
  return isBusinessHours(now, env.VOICE_TZ ?? 'America/Chicago', env.VOICE_BUSINESS_HOURS ?? '08:00-17:00');
}

/** How long one person's cell rings (Jim: "12 seconds, whatever is a reasonable amount of time"). */
export function ringThroughTimeoutSec(env: Env = process.env): number {
  const n = Number(env.VOICE_RING_THROUGH_TIMEOUT ?? 12);
  return Number.isFinite(n) ? Math.min(30, Math.max(8, Math.floor(n))) : 12;
}

/** Seconds the person has to press 1 once they have picked up and heard who is calling. */
export const PRESS_ONE_SECONDS = 6;

/** Jim: "I don't want to go down the list like try one, try two, try three, try four… two's enough." */
export const RING_THROUGH_MAX_PEOPLE = 2;

/**
 * How many people one call may ring, in rotation order (`VOICE_RING_THROUGH_MAX_PEOPLE`).
 * Two unless set (Jim's rule above); Chris 2026-12-11 wants the call to be able to work
 * further down the list, so it is a setting. Never more than six: at twelve seconds each
 * that is over a minute of somebody's phone ringing for one caller.
 */
export function ringMaxPeople(env: Env = process.env): number {
  const n = Number((env.VOICE_RING_THROUGH_MAX_PEOPLE ?? '').trim());
  return Number.isInteger(n) && n >= 1 ? Math.min(6, n) : RING_THROUGH_MAX_PEOPLE;
}

/**
 * When the assistant starts the ring (`VOICE_RING_THROUGH_WHEN`):
 * - `asked` (the default, Jim 2026-11-27): only when the caller asks for a person.
 * - `every_call` (Chris 2026-12-11: "answer their questions but also be searching through
 *   the queue on getting a real person to answer"): on every real call, as soon as the
 *   assistant has the caller's name, without waiting to be asked. A recorded message, a
 *   sales call or a wrong number rings nobody.
 * Anything else reads as `asked`, so a typo cannot start ringing cells on every call.
 */
export type RingThroughWhen = 'asked' | 'every_call';

export function ringThroughWhen(env: Env = process.env): RingThroughWhen {
  return (env.VOICE_RING_THROUGH_WHEN ?? '').trim().toLowerCase() === 'every_call' ? 'every_call' : 'asked';
}

export type RingPerson = { userId: string; name: string; number: string };

/**
 * Kept on the Twilio parent row (`calls.ring_through`).
 * - ringing:   plan[step]'s cell is ringing (or they are hearing who is calling)
 * - connected: plan[step] pressed 1 and was joined to the caller
 * - missed:    nobody took it (also: there was nobody to ring, plan empty)
 * - ended:     the caller left while it rang; nobody is counted as having missed it
 */
export type RingThroughState = {
  state: 'ringing' | 'connected' | 'missed' | 'ended';
  step: number;
  plan: RingPerson[];
  /** The Twilio call to the person being rung. */
  legSid: string | null;
  callerName: string | null;
  /** One sentence on what the call is about, read to the person who picks up (Jim 2026-12-16). */
  summary?: string | null;
  startedAt: string;
  answeredUserId?: string | null;
  answeredName?: string | null;
  /** The assistant platform's live-control address for this call, when it sent one. */
  controlUrl?: string | null;
  /** The caller has heard that nobody could be reached. */
  toldCaller?: boolean;
  /** The ring started on its own (every-call mode); the caller did not ask for a person. */
  unasked?: boolean;
};

/**
 * Who to ring, from the people coming up in the rotation (already in order,
 * each once). A person with no cell saved cannot be rung and is passed over;
 * so is a cell that is one of our own lines or the caller's own number.
 */
export function chooseRingPlan(
  comingUp: { id: string; name: string; phone: string | null }[],
  opts: { reserved: ReadonlySet<string>; caller: string | null; max?: number },
): RingPerson[] {
  const max = opts.max ?? RING_THROUGH_MAX_PEOPLE;
  const out: RingPerson[] = [];
  const seen = new Set<string>();
  for (const p of comingUp) {
    const number = toE164(p.phone ?? null);
    if (!number || opts.reserved.has(number) || number === opts.caller || seen.has(number)) continue;
    seen.add(number);
    out.push({ userId: p.id, name: p.name, number });
    if (out.length >= max) break;
  }
  return out;
}

export function firstRing(i: {
  plan: RingPerson[];
  callerName: string | null;
  /** What the call is about, already made fit to read out (`spokenSummary`). */
  summary?: string | null;
  controlUrl: string | null;
  now: Date;
  /** True when the ring started without the caller asking (every-call mode). */
  unasked?: boolean;
}): RingThroughState {
  return {
    state: i.plan.length > 0 ? 'ringing' : 'missed',
    step: 0,
    plan: i.plan,
    legSid: null,
    callerName: i.callerName,
    ...(i.summary ? { summary: i.summary } : {}),
    startedAt: i.now.toISOString(),
    controlUrl: i.controlUrl,
    ...(i.unasked ? { unasked: true } : {}),
  };
}

/** The person being rung did not take it: the next one's turn, or nobody is left. */
export function afterMiss(s: RingThroughState): RingThroughState {
  const next = s.step + 1;
  return next < s.plan.length
    ? { ...s, step: next, legSid: null }
    : { ...s, state: 'missed', legSid: null };
}

export function afterAccept(s: RingThroughState): RingThroughState {
  const person = s.plan[s.step];
  return { ...s, state: 'connected', answeredUserId: person.userId, answeredName: person.name };
}

/**
 * What a finished ring means for the lead (GFT-1127-02).
 * - taken:  the lead is that person's; whoever was rung before them is skipped
 * - missed: everyone rung is skipped and the lead goes to the next person after them
 * - null:   nothing was rung, or the caller left first; the rotation runs as usual
 */
export type RingOutcome =
  | { kind: 'taken'; userId: string; name: string; missed: RingPerson[] }
  | { kind: 'missed'; tried: RingPerson[] };

export function ringOutcome(s: RingThroughState | null | undefined): RingOutcome | null {
  if (!s) return null;
  if (s.state === 'connected' && s.answeredUserId) {
    return {
      kind: 'taken',
      userId: s.answeredUserId,
      name: s.answeredName ?? s.plan[s.step]?.name ?? 'Team',
      missed: s.plan.slice(0, s.step),
    };
  }
  if (s.state === 'missed' && s.plan.length > 0) return { kind: 'missed', tried: s.plan };
  return null;
}

/**
 * Did the caller ask for a person on this call? Any ring that did not start on its own
 * counts, however it ended (also when the caller left while a cell was ringing): a caller
 * who asked for a person is never a soft lead.
 */
export function askedForPerson(s: RingThroughState | null | undefined): boolean {
  return !!s && s.unasked !== true;
}

/** One line for the Calls page. */
export function ringThroughWords(s: RingThroughState | null | undefined): string | null {
  if (!s) return null;
  const names = (people: RingPerson[]) => people.map((p) => p.name).join(', then ');
  // A ring that started on its own must not read as the caller asking.
  const lead = s.unasked ? 'Tried the team.' : 'Asked for a person.';
  switch (s.state) {
    case 'connected': {
      const missed = s.plan.slice(0, s.step);
      const took = s.answeredName ?? s.plan[s.step]?.name ?? 'someone';
      return missed.length
        ? `${lead} Rang ${names(missed)} (no answer), then ${took} took the call.`
        : `${lead} ${took} took the call.`;
    }
    case 'missed':
      return s.plan.length
        ? `${lead} Rang ${names(s.plan)}: nobody took it.`
        : `${lead} Nobody could be rung.`;
    case 'ended':
      return `${lead} The caller left while ${names(s.plan.slice(0, s.step + 1))} was being rung.`;
    default:
      return `${lead} Ringing ${s.plan[s.step]?.name ?? 'the team'}.`;
  }
}

/**
 * What the On call page says about ringing a person through right now:
 * whether it is on, who would be rung, and who cannot be because no cell is
 * saved for them.
 */
export function ringThroughPageWords(i: {
  mode: RingThroughMode;
  open: boolean;
  plan: RingPerson[];
  noCell: string[];
  seconds: number;
  /** The quiet window in force ("21:00-07:00"), or null when there is none. */
  quiet?: string | null;
  /** When the ring starts; `asked` when left out. */
  when?: RingThroughWhen;
}): string[] {
  if (i.mode === 'off') {
    return ['Ringing a person through is switched off: a caller who asks for a person is offered a callback.'];
  }
  const everyCall = i.when === 'every_call';
  const lines: string[] = [];
  if (i.plan.length === 0) {
    lines.push(
      'A caller who asks for a person cannot be put through yet: nobody in the rotation who is working today has a cell saved. An admin adds cells on the Users page.',
    );
  } else {
    const who = i.plan.map((p) => p.name).join(', then ');
    lines.push(
      `${everyCall ? 'Every real caller, once the assistant has their name' : 'A caller who asks for a person'}: the assistant rings ${who} (${i.seconds} seconds each) and keeps talking meanwhile. Press 1 to take the call. Someone who does not pick up keeps their turn; whoever takes a call that was not their turn is passed over when their own turn comes.`,
    );
  }
  if (i.plan.length > 0 && !i.open && i.mode === 'business_hours') {
    lines.push('Outside business hours nobody is rung; the assistant offers a callback.');
  }
  if (i.quiet) {
    lines.push(
      `Between ${quietWords(i.quiet)} nobody is rung on any day: the assistant says no one is available to take a call and that a message is being sent to the team.`,
    );
  }
  if (i.noCell.length > 0) lines.push(`No cell saved, so cannot be rung: ${i.noCell.join(', ')}.`);
  return lines;
}

// ---------------------------------------------------------------- the assistant's side

/**
 * The tool the phone assistant uses to start the ring. It is offered on every
 * turn while the feature is on, so the cached prompt prefix never changes; the
 * per-turn note says whether it may be used.
 */
export const REACH_TEAM_TOOL = {
  name: 'reach_team',
  description:
    'Start ringing a GoFlyTexas team member so the caller can be put through to a person right now. Use it only when the call details say reaching a person is possible, only when the caller has asked to speak to a person now (never for a caller who asked for a call back), and at most once per call. It returns nothing: in the same reply tell the caller you will try to put them in touch with someone on the team right now and that you can keep going with their questions while you wait to see if someone picks up, then keep helping.',
  input_schema: {
    type: 'object' as const,
    properties: {
      caller_name: {
        type: 'string',
        description: "The caller's first and last name as they gave it, or an empty string if they have not given one.",
      },
      summary: {
        type: 'string',
        description:
          'One plain sentence, 25 words at most, read aloud to the team member before they take the call: what the caller wants and what has been covered so far. Do not put the caller\'s name or phone number in it. Example: "Asking what it costs to go from zero to commercial pilot; I gave the private pilot estimate and they want to talk it through."',
      },
    },
    required: [],
  },
};

/**
 * The same tool when the ring starts on every real call. Its own constant, so the
 * prompt prefix stays the same from turn to turn within a mode.
 */
export const REACH_TEAM_TOOL_EVERY_CALL = {
  ...REACH_TEAM_TOOL,
  description:
    'Start ringing a GoFlyTexas team member so the caller can be put through to a person. Use it only on a turn whose call details say reaching a person is possible: then use it as soon as you know the caller\'s name, without waiting to be asked, and at most once per call. If the call details say reaching a person is not possible, or that nobody takes calls at this hour, never use it, whatever else you know. Never use it for a recorded message, a sales or marketing call, or a wrong number. It returns nothing: say one short sentence telling the caller you are also trying to get one of the team on the line, and keep helping.',
};

export function reachTeamTool(when: RingThroughWhen) {
  return when === 'every_call' ? REACH_TEAM_TOOL_EVERY_CALL : REACH_TEAM_TOOL;
}

/** Said when the assistant started the ring without saying anything itself. */
export const REACHING_LINE =
  "I'll try to put you in touch with someone on our team right now. While I wait to see if someone picks up, I can keep going with your questions.";

/** The same, when the caller did not ask: the ring started on its own. */
export const REACHING_LINE_EVERY_CALL =
  "I'm also trying to get one of our team on the line for you. I can keep helping while I do.";

export function reachingLine(when: RingThroughWhen): string {
  return when === 'every_call' ? REACHING_LINE_EVERY_CALL : REACHING_LINE;
}

/**
 * Said when the assistant reached for the tool on a turn it was told not to (nobody can be
 * rung, or it is inside the quiet hours) and said nothing itself. Nobody is rung, so the
 * caller must not be told that someone is being reached.
 */
export const NOT_REACHING_LINE = 'Thanks. What can I help you with today?';

/**
 * Did the assistant just tell the caller it is reaching a person? On the live line and in the
 * model check (12/16) it was seen to say "I'm trying to reach someone for you now" without
 * using the tool, most often when the caller would not give a name: the caller waits and
 * nobody's phone rings. The route starts the ring itself when this is true on a turn that
 * may ring, so what the caller was told is what happens.
 *
 * Narrow on purpose: a statement that it is doing it ("I'm trying…", "I'll try…", "Let me
 * get…"), naming who, in a sentence that is not a question, not an offer of a choice and
 * not about a call back.
 */
export function claimsToBeReaching(text: string): boolean {
  const DOING = /\b(i'm|i am|i'll|i will|let me)\b[^.!?]*?\b(try(ing)? to (reach|get|connect|put)|getting|get|reaching|reach|connecting|connect|put(ting)? you (in (touch|contact)|through))\b/i;
  const WHO = /\b(someone|somebody|a person|an instructor|one of (our|the) (instructors|team)|(a|the) team member|the team|the front desk)\b/i;
  const NOT = /\bcall(s|ing)?\b[^.!?]*\bback\b|\bcallback\b|\bgive you a call\b|\bstill\b|\bcould(n't| not)\b|\bwas(n't| not)\b/i;
  return text
    .replace(/[\u2018\u2019]/g, "'")
    .split(/(?<=[.!?])\s+/)
    .some((sentence) => !sentence.trim().endsWith('?') && DOING.test(sentence) && WHO.test(sentence) && !NOT.test(sentence) && !/\bor\b/i.test(sentence));
}

/** May this turn's use of the tool start a ring? Only when the turn's note said it was possible. */
export function mayStartRing(view: RingNoteView): boolean {
  return view.kind === 'available';
}

/** Said when the assistant reached for the tool again while a phone was already ringing. */
export const STILL_TRYING_LINE = "I'm still trying to reach someone. I can keep helping while I do.";

/**
 * What the caller hears when the assistant used the tool and said nothing itself. It has
 * to be true for the turn: "trying to reach someone" only when a ring starts or is under
 * way, never when nobody can be rung.
 */
export function toolFallbackLine(view: RingNoteView | null | undefined, when: RingThroughWhen): string {
  if (!view) return NOT_REACHING_LINE;
  if (view.kind === 'available') return reachingLine(when);
  if (view.kind === 'state') return view.state.state === 'ringing' ? STILL_TRYING_LINE : NOBODY_LINE;
  return NOT_REACHING_LINE;
}

/** Said to the caller when nobody took it. */
export const NOBODY_LINE =
  "I'm sorry, I couldn't reach anyone just now. I can take your details and have someone call you right back.";

export type RingNoteView =
  | { kind: 'available' }
  | { kind: 'unavailable' }
  /** Inside the quiet window; `between` is `quietWords` of it. */
  | { kind: 'quiet'; between: string }
  | { kind: 'state'; state: RingThroughState };

/**
 * The asked-only note for a turn on which a person can be rung. Reworded 2026-12-16 after the
 * first week on the live line:
 * - "Front desk" and "Representative" were not heard as asking for a person, and the name was
 *   asked for until the caller gave up; now a first name is enough and a caller who will not
 *   give one is rung through anyway.
 * - A caller who wanted to buy a gift certificate, and two who asked only for a call back,
 *   had cells rung for them. A booking or a purchase now gets the choice (a call back, or
 *   someone on the line now) and rings only on "now"; a request for a call back rings nobody.
 *
 * 2026-12-17 (Jim: tell the caller it will try to put them in contact with someone, start
 * ringing right then, and say it can go on with the discussion while waiting): only the
 * sentence on what to say when the tool is used changed. Two fuller versions were tried and
 * dropped: with more words in that rule the model rang for a caller who only wanted to book
 * in 2 of 4 runs of `scripts/voice-assistant-first-check.ts`, and with the instruction as its
 * own last paragraph in 4 of 4. Run both check scripts four times after any change here.
 */
const AVAILABLE_NOTE = [
  '[Reaching a person is possible on this call.',
  'WHO HAS ASKED FOR A PERSON: a caller who asks to speak or talk to a person, a human, somebody, someone on the team, a representative, an operator, the front desk or an instructor, in any words, even one or two ("Front desk.", "Representative."), and about anything, booking included ("I want to speak to someone about scheduling"). Do not offer them a callback or a choice. What you do next depends on the name. You already have a name, first name is enough: use the reach_team tool now. You have no name and have not asked for it on this call: ask for it, and do not use the tool yet. You have no name and your previous message already asked for it: do not ask again; use the reach_team tool now, with the name if this reply gave one and with an empty name if it did not. Use the tool once per call. When you use it, tell them in your own short words that you will try to put them in touch with someone on the team right now, and that you can keep going with their questions while you wait to see if someone picks up; never say you are trying to reach someone on a turn where you did not use the tool. Never promise that someone will pick up.',
  'WHO HAS NOT: a caller who wants to book, schedule, buy or pay for something, a gift certificate included, has not asked for a person. Tell them an instructor takes care of that and offer the choice, one time, in one sentence: an instructor can call them back, or you can try to get someone on the line right now. Use reach_team only if they choose now; if they choose the call back, confirm the number and do not use reach_team.',
  'A caller who asks for a call back, or to leave a name or a message for someone to call, wants a call back and nothing else: confirm the number, and do not use reach_team on this turn, even if they asked for a person earlier in the call.',
  'Do not bring up reaching a person in any other case.]',
].join(' ');

/** Volatile per-turn note for the assistant; rides on the last user message like the call details. */
export function ringThroughNote(view: RingNoteView, when: RingThroughWhen = 'asked'): string {
  if (view.kind === 'available' && when === 'every_call') {
    return "[Reaching a person is possible on this call, and the team wants a person on the line for every real caller. As soon as you know the caller's name, use the reach_team tool, once, without waiting to be asked, tell them in one short sentence that you are also trying to get one of the team on the line, and keep answering their questions as usual. If you do not have their name yet, ask for it first. Do not use reach_team for a recorded message, a sales or marketing call, or a wrong number. If the caller asks for a person before you have used it, do not offer a callback: get their name and use it. Never promise that someone will pick up.]";
  }
  if (view.kind === 'available') {
    return AVAILABLE_NOTE;
  }
  if (view.kind === 'unavailable') {
    return when === 'every_call'
      ? '[Reaching a person is not possible right now: do not use reach_team on this turn, even though you may know the caller\'s name. Help them yourself as usual, and if they ask for a person, flag a priority callback.]'
      : '[Reaching a person is not possible right now: do not use reach_team. If they ask for a person, flag a priority callback as usual.]';
  }
  if (view.kind === 'quiet') {
    return `[Nobody on the team takes calls between ${view.between}, and it is inside those hours now: do not use reach_team. If the caller asks for a person, tell them once, in one short sentence, that no one is available to take a call at this hour and that a message is being sent to the team to call them back. Then flag a priority callback as usual. Do not promise a time.]`;
  }
  const s = view.state;
  if (s.state === 'ringing') {
    return '[You are trying to reach a team member and their phone is ringing right now. Do not use reach_team again. Keep the conversation going: answer what the caller asks, and if they have nothing to ask, offer one thing they may want to know about what they called for. Do not end the call unless they want to go. If they ask, say you are still trying.]';
  }
  if (s.toldCaller) {
    return when === 'every_call'
      ? '[The caller has already been told that nobody on the team could be reached. Do not use reach_team again and do not say it again. Keep helping them, and make sure you have their details for a priority callback.]'
      : '[The caller has already been told that nobody on the team could be reached. Do not use reach_team again and do not say it again. Take their message for a priority callback.]';
  }
  // On an every-call ring the caller did not ask for a person and may still be mid-question:
  // say it once and carry on, where a caller who asked is taken straight to a message.
  return when === 'every_call'
    ? '[Nobody on the team picked up just now. Do not use reach_team again. Tell the caller once, in one short sentence, that nobody on the team is free right now and that someone will call them back, then keep helping them and make sure you have their details for a priority callback.]'
    : '[Nobody on the team picked up just now. Do not use reach_team again: it is finished for this call and using it does nothing. Tell the caller once, in one short sentence, that you could not reach anyone, then take their message for a priority callback. Saying so is all a callback takes.]';
}

/** A name fit to be read out to a team member: letters and the marks names carry, nothing else. */
export function spokenName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const clean = raw
    .replace(/[^A-Za-z\u00C0-\u024F\s'.-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
  return clean.length >= 2 ? clean : null;
}

/** The summary is read in five to ten seconds (Jim: "a brief summary (5-10 second)"): about 25 words. */
export const SUMMARY_MAX_CHARS = 170;

/**
 * What the assistant wrote about the call, made fit to read to a team member: plain
 * characters only, one or two sentences, cut at a word when it runs long. Null when
 * there is nothing worth reading.
 */
export function spokenSummary(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let clean = raw
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[^A-Za-z0-9\u00C0-\u024F\s'.,;:$%/-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (clean.length < 8) return null;
  if (clean.length > SUMMARY_MAX_CHARS) {
    const cut = clean.slice(0, SUMMARY_MAX_CHARS);
    const sentenceEnd = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('; '));
    const wordEnd = cut.lastIndexOf(' ');
    clean = sentenceEnd > 60 ? cut.slice(0, sentenceEnd) : wordEnd > 60 ? cut.slice(0, wordEnd) : cut;
  }
  clean = clean.replace(/[\s,;:/-]+$/, '');
  return /[.!?]$/.test(clean) ? clean : `${clean}.`;
}

/** The control address must be the assistant platform's own, over https. */
export function trustedControlUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && (u.hostname === 'vapi.ai' || u.hostname.endsWith('.vapi.ai')) ? u.toString() : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- the person's side

/**
 * What the person hears when they pick up (Jim 11/27: "I have a GoFly Texas call on the phone
 * for you. Her name is Susie Johnson."; 12/16: "a brief summary (5-10 second) about what has
 * been discussed and what their name is prior to connection"). Who, then what it is about,
 * then the key to press. A 1 pressed while it is still being read takes the call.
 */
export function ringThroughWhisperLine(callerName: string | null, fromE164: string | null, summary?: string | null): string {
  const name = spokenName(callerName);
  const who = name ?? formatSpoken(fromE164);
  const about = spokenSummary(summary);
  return [`GoFlyTexas call for you${who ? ` from ${who}` : ''}.`, about, 'Press 1 to take the call.'].filter(Boolean).join(' ');
}

/** Both sides of the call meet in a room named after the caller's call. */
export function ringRoom(parentSid: string): string {
  return `rt-${safeQuery(parentSid)}`;
}

const ROOM_ATTRS = 'startConferenceOnEnter="true" endConferenceOnExit="true" beep="false" waitUrl=""';

/** Played to the person when they pick up; no 1 within the wait hangs up their leg. */
export function ringWhisperTwiml(i: {
  baseUrl: string;
  parentSid: string;
  step: number;
  line: string;
  voice?: string;
}): string {
  const action = routeUrl(i.baseUrl, '/api/voice/twilio/ring-through/accept', { parent: i.parentSid, step: i.step });
  return twiml(
    `<Gather input="dtmf" numDigits="1" timeout="${PRESS_ONE_SECONDS}" action="${escapeXml(action)}" method="POST">${say(i.line, i.voice)}</Gather><Hangup/>`,
  );
}

/** The person pressed 1: into the room. */
export function joinAsTeamTwiml(i: { parentSid: string; voice?: string }): string {
  return twiml(
    `${say('Connecting you now.', i.voice)}<Dial><Conference ${ROOM_ATTRS}>${escapeXml(ringRoom(i.parentSid))}</Conference></Dial>`,
  );
}

/**
 * The caller leaves the assistant and joins the room. Recorded the same way an
 * answered call is, so the conversation is transcribed and filed on the lead
 * by the existing recording and dial-result routes.
 */
export function joinAsCallerTwiml(i: { baseUrl: string; parentSid: string; personName: string; voice?: string }): string {
  const recording = routeUrl(i.baseUrl, '/api/voice/twilio/recording');
  const action = routeUrl(i.baseUrl, '/api/voice/twilio/dial-result', { parent: i.parentSid });
  const first = spokenName(i.personName)?.split(' ')[0] ?? 'someone';
  return twiml(
    `${say(`I have ${first} on the line for you now.`, i.voice)}<Dial record="record-from-answer-dual" recordingStatusCallback="${escapeXml(recording)}" recordingStatusCallbackEvent="completed absent" recordingStatusCallbackMethod="POST" action="${escapeXml(action)}" method="POST" timeLimit="3600"><Conference ${ROOM_ATTRS}>${escapeXml(ringRoom(i.parentSid))}</Conference></Dial>`,
  );
}

/** The person pressed 1 but the caller had already gone. */
export function callerGoneTwiml(voice?: string): string {
  return twiml(`${say('The caller hung up before I could connect you. Their details will be in your email.', voice)}<Hangup/>`);
}

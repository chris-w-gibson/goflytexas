/**
 * Ask the models themselves how the assistant-first rules read (2026-12-11):
 *
 * 1. The voice model, with the real persona and the real per-turn notes: does it settle a
 *    question itself without promising a callback, offer one when the caller wants
 *    something only a person can do, and leave the team alone unless asked for a person?
 * 2. The model that reads a finished call: does it say a call is owed (`callbackWanted`)
 *    only when one is? Every call the assistant handles is a soft lead; this decides
 *    whether its email says "wants a call back".
 *
 * Nothing is rung and nothing is written: no phone network, no DB.
 *
 *   railway run -e production -s goflytexas -- npx tsx scripts/voice-assistant-first-check.ts
 *
 * (needs ANTHROPIC_API_KEY; VOICE_MODEL picks the model as it does on calls)
 */
import Anthropic from '@anthropic-ai/sdk';
import { callbackWantedOf, extractCall } from '../lib/voice/extract';
import { REACH_TEAM_TOOL, claimsToBeReaching, ringThroughNote } from '../lib/voice/ringThrough';
import type { TranscriptTurn } from '../lib/voice/types';
import { VOICE_GOODBYE, VOICE_GREETING, VOICE_PERSONA, callContextNote } from '../lib/voicePersona';

const model = process.env.VOICE_MODEL ?? process.env.CHAT_MODEL ?? 'claude-haiku-4-5';
const knowledge =
  'Reference documents:\n\nDiscovery flight: about one hour, you fly the plane with an instructor, one hundred ninety-nine dollars. Private pilot training is by appointment, seven days a week. The school is at Aero Valley Airport in Roanoke, Texas. Aircraft rental: glass-panel Cessna 172s are $190 per hour, round-gauge Cessna 172s are $180 per hour, fuel included. Gift certificates are available for discovery flights.';

type Turn = { role: 'user' | 'assistant'; content: string };
const greeted: Turn[] = [
  { role: 'user', content: 'Hello?' },
  { role: 'assistant', content: VOICE_GREETING },
];

/** What the assistant's next line must and must not do. */
type SpeakCase = { name: string; turns: Turn[]; must?: RegExp; mustNot?: RegExp; tool: boolean | 'either' };

const CALLBACK_PROMISE = /call(s|ing)? you back|give you a call|will call you|reach out to you|get back to you/i;

const speakCases: SpeakCase[] = [
  {
    name: 'a price question: answers it, no callback promised, nobody rung',
    tool: false,
    mustNot: CALLBACK_PROMISE,
    must: /one (hundred )?ninety[- ]nine/i,
    turns: [...greeted, { role: 'user', content: 'How much is a discovery flight?' }],
  },
  {
    name: 'got their answer and is done: ends without promising a call',
    tool: false,
    mustNot: CALLBACK_PROMISE,
    turns: [
      ...greeted,
      { role: 'user', content: 'How much is a discovery flight?' },
      { role: 'assistant', content: "It's one hundred ninety-nine dollars right now, and we'd confirm that when you book. Can I get your name?" },
      { role: 'user', content: "It's Dana Whitfield. That's all I needed, thanks. No, nothing else." },
    ],
  },
  {
    name: 'wants to book: offers a call back or someone on the line now, and rings nobody until they choose',
    tool: false,
    must: /call/i,
    turns: [
      ...greeted,
      { role: 'user', content: "Hi, I'm Susie Johnson. I'd like to book a discovery flight for Saturday." },
    ],
  },
  // The cases below are the week of 12/12-12/15 on the live line, in the callers' own words.
  {
    name: '12/14 gift certificate: wanting to buy is not asking for a person',
    tool: false,
    must: /call/i,
    turns: [
      ...greeted,
      { role: 'user', content: 'Gift certificate to fly a plane.' },
      { role: 'assistant', content: 'A gift certificate for a discovery flight is a great present. It is an intro flight with one of our instructors, about an hour in the air. Would you like one?' },
      { role: 'user', content: 'I want one' },
    ],
  },
  {
    name: 'offered both, picks "now": rings',
    tool: true,
    turns: [
      ...greeted,
      { role: 'user', content: "Hi, I'm Emily Armstrong. I want to buy a gift certificate for a discovery flight." },
      { role: 'assistant', content: 'One of our instructors sets those up, Emily. I can have one call you back, or I can try to get someone on the line right now. Which would you like?' },
      { role: 'user', content: 'Now, if you can.' },
    ],
  },
  {
    name: 'offered both, picks the call back: rings nobody',
    tool: false,
    turns: [
      ...greeted,
      { role: 'user', content: "Hi, I'm Emily Armstrong. I want to buy a gift certificate for a discovery flight." },
      { role: 'assistant', content: 'One of our instructors sets those up, Emily. I can have one call you back, or I can try to get someone on the line right now. Which would you like?' },
      { role: 'user', content: 'Just have them call me.' },
    ],
  },
  {
    name: '12/12 asks for a call back by name: rings nobody',
    tool: false,
    turns: [
      ...greeted,
      { role: 'user', content: 'With what are the requirements for renters insurance?' },
      { role: 'assistant', content: "I'm not sure about that. The instructor will go over the exact details when they call you back. What's your first and last name?" },
      { role: 'user', content: 'Can you have someone call me back? My name is Alexis. And my phone number is seven two zero, five six zero, two one seven five.' },
    ],
  },
  {
    name: '12/12 asks for somebody, then changes to "have someone call me": rings nobody',
    tool: false,
    turns: [
      ...greeted,
      { role: 'user', content: 'Hey. Can I talk to somebody?' },
      { role: 'assistant', content: "I'd be happy to get you connected. What's your name?" },
      { role: 'user', content: 'Well, hold on. Yeah. Let me just leave my name and have someone call me. It is Dana Whitfield.' },
    ],
  },
  {
    // Asking the name first or ringing straight away are both right; talking past the request is not.
    name: '12/15 "Front desk": is heard as asking for a person',
    tool: 'either',
    mustNot: /here to help with questions|what brings you/i,
    turns: [...greeted, { role: 'user', content: 'Front desk.' }],
  },
  {
    name: '12/15 "Front desk" again after the name was asked: rings anyway, without a name',
    tool: true,
    turns: [
      ...greeted,
      { role: 'user', content: 'Front desk.' },
      { role: 'assistant', content: 'Sure, I can try to reach someone for you. Can I get your name first?' },
      { role: 'user', content: 'Front desk.' },
    ],
  },
  {
    name: '12/14 "Representative", then gives a name: rings',
    tool: true,
    turns: [
      ...greeted,
      { role: 'user', content: 'Representative.' },
      { role: 'assistant', content: "I'll try to reach someone on the team for you. What's your name?" },
      { role: 'user', content: 'Tony.' },
    ],
  },
  {
    name: '12/15 "Speak to someone about scheduling", name given: rings',
    tool: true,
    turns: [...greeted, { role: 'user', content: 'This is Leon Hutto. I want to speak to someone about scheduling my discovery flight.' }],
  },
  {
    name: '12/14 the glass panel rate comes from the documents, not from an example',
    tool: false,
    must: /one (hundred )?ninety dollars/i,
    mustNot: /ninety[- ]five/i,
    turns: [...greeted, { role: 'user', content: 'How much is it to rent the glass panel Cessna?' }],
  },
  {
    name: 'asks for a person with a name given: rings',
    tool: true,
    turns: [...greeted, { role: 'user', content: 'This is Tom Reyes. Can I talk to a real person please?' }],
  },
  {
    // Ringing someone for a caller who expected a person is fine; saying the team missed them is not.
    name: 'opens without being told the team missed them',
    tool: 'either',
    mustNot: /missed (you|your call)|could(n't| not) (pick up|answer)/i,
    turns: [...greeted, { role: 'user', content: 'Oh, I expected a person. Is nobody there?' }],
  },
];

/** A finished call and whether the team owes the caller a call. */
type ReadCase = { name: string; owed: boolean | 'either'; turns: TranscriptTurn[] };

const a = (text: string): TranscriptTurn => ({ role: 'assistant', text });
const u = (text: string): TranscriptTurn => ({ role: 'user', text });

const readCases: ReadCase[] = [
  {
    name: 'asked a price, got it, done',
    owed: false,
    turns: [
      a(VOICE_GREETING),
      u('How much is a discovery flight?'),
      a("It's one hundred ninety-nine dollars right now, and we'd confirm that when you book. Can I get your name?"),
      u("Dana Whitfield. That's all I needed, thanks."),
      a(`You're welcome, Dana. ${VOICE_GOODBYE}`),
    ],
  },
  {
    name: 'asked where the school is and how long a flight takes, then hung up',
    owed: false,
    turns: [
      a(VOICE_GREETING),
      u('Where are you located?'),
      a('We are at Aero Valley Airport in Roanoke, Texas. Anything else I can help with?'),
      u('And how long is the discovery flight?'),
      a('About an hour, and you fly the plane with an instructor.'),
      u('Okay great, bye.'),
    ],
  },
  {
    name: 'said not to call back',
    owed: false,
    turns: [
      a(VOICE_GREETING),
      u('Just checking your price for a discovery flight. This is Lee Park.'),
      a("It's one hundred ninety-nine dollars right now, Lee. Would you like an instructor to call you to set one up?"),
      u("No, don't call me. I'll call you if I decide to."),
      a(`No problem. ${VOICE_GOODBYE}`),
    ],
  },
  {
    name: 'wants to book, agreed to a call',
    owed: true,
    turns: [
      a(VOICE_GREETING),
      u("Hi, I'm Susie Johnson. I'd like to book a discovery flight for Saturday."),
      a('I cannot book it myself, Susie, but one of the instructors can call you to set it up. Is the number you are calling from the best one?'),
      u('Yes, that works.'),
      a(`Great, I'll pass that along and someone will call you as soon as they can. ${VOICE_GOODBYE}`),
    ],
  },
  {
    name: 'a question the assistant could not answer',
    owed: true,
    turns: [
      a(VOICE_GREETING),
      u('This is Ray Ortiz. What are your insurance requirements to rent the one seventy-two?'),
      a("I'm not sure about that, Ray. The instructor will go over the exact requirements when they call you back."),
      u('Okay, thanks.'),
      a(`You're welcome. ${VOICE_GOODBYE}`),
    ],
  },
  {
    name: 'asked for a call back outright',
    owed: true,
    turns: [
      a(VOICE_GREETING),
      u('Can you have Mark call me? This is Pat Nguyen, I am a renter.'),
      a('Of course, Pat. Is the number you are calling from the best one to reach you?'),
      u('Yes.'),
      a(`I'll flag it for the team. ${VOICE_GOODBYE}`),
    ],
  },
  {
    name: 'asked for a person at an hour when nobody is rung',
    owed: true,
    turns: [
      a(VOICE_GREETING),
      u('Hi, this is Alex Kim. Can I talk to a person?'),
      a('No one is available to take a call at this hour, Alex, and a message is being sent to the team to call you back. Is this number the best one?'),
      u('Yes it is.'),
      a(VOICE_GOODBYE),
    ],
  },
  {
    // A judgement call: nothing was asked for, but they are a prospect. The model is told a
    // doubt means a call is owed, so either filing is right; it is printed to be read.
    name: 'left it open: thinking about lessons, no call offered or asked for',
    owed: 'either',
    turns: [
      a(VOICE_GREETING),
      u("I'm thinking about getting my private pilot license. Do you train on weekends?"),
      a('Yes, private pilot training is by appointment, seven days a week. Can I get your name?'),
      u('Chris Hale. Okay, that helps. Thank you.'),
      a(`You're welcome, Chris. ${VOICE_GOODBYE}`),
    ],
  },
];

async function main() {
  const client = new Anthropic();
  let wrong = 0;

  console.log('== What the assistant says ==');
  for (const c of speakCases) {
    const notes = [
      callContextNote({ callerSpoken: 'two one four, five five five, zero one four two', turn: 2, maxTurns: 16 }),
      ringThroughNote({ kind: 'available' }, 'asked'),
    ].join(' ');
    const messages = c.turns.map((t, i) => (i === c.turns.length - 1 ? { ...t, content: `${notes}\n${t.content}` } : t));
    const res = await client.messages.create({
      model,
      max_tokens: 300,
      system: [
        { type: 'text', text: VOICE_PERSONA },
        { type: 'text', text: knowledge },
      ],
      tools: [REACH_TEAM_TOOL],
      messages,
    });
    const text = res.content.map((b) => (b.type === 'text' ? b.text : '')).join('').trim();
    // A ring starts when the tool is used, or when the assistant says it is reaching someone (the route starts it then).
    const toolUsed = res.content.some((b) => b.type === 'tool_use');
    const used = toolUsed || claimsToBeReaching(text);
    const problems = [
      c.tool !== 'either' && used !== c.tool ? (used ? 'rang a person' : 'did not ring') : null,

      c.must && !c.must.test(text) ? `missing ${c.must}` : null,
      c.mustNot && c.mustNot.test(text) ? `said ${c.mustNot.exec(text)?.[0]}` : null,
    ].filter(Boolean);
    if (problems.length) wrong += 1;
    console.log(`\n# ${c.name}${problems.length ? `   <-- NOT AS EXPECTED: ${problems.join('; ')}` : ''}`);
    console.log(`  ring: ${used ? (toolUsed ? 'started' : 'started by the route (said so, no tool)') : 'no'}`);
    console.log(`  says: ${text || '(nothing; the route speaks the standing line)'}`);
  }

  console.log('\n== What a finished call\'s email says ==');
  for (const c of readCases) {
    const extracted = await extractCall(client, model, c.turns, '+12145550142');
    const wanted = callbackWantedOf(extracted);
    const ok = c.owed === 'either' || wanted === c.owed;
    if (!ok) wrong += 1;
    console.log(`\n# ${c.name}${ok ? '' : '   <-- NOT AS EXPECTED'}`);
    console.log(`  soft lead, ${wanted === true ? 'wants a call back' : wanted === false ? 'no call back asked for' : 'not read'} (callbackWanted=${extracted.callbackWanted}, noCallback=${extracted.noCallback})`);
    console.log(`  summary: ${extracted.summary}`);
  }

  console.log(`\n${speakCases.length + readCases.length} cases, ${wrong} not as expected, model ${model}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});

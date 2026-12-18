/**
 * Ask the voice model itself how it behaves around ringing a person through:
 * made-up caller turns with the real persona, the real per-turn notes and the
 * real reach_team tool. Prints, per case, whether the tool was used, with what
 * name, and what would be spoken. Nothing is rung: no phone network, no DB.
 *
 *   railway run -e production -s goflytexas -- npx tsx scripts/voice-ring-through-check.ts
 *
 * (needs ANTHROPIC_API_KEY; VOICE_MODEL picks the model as it does on calls)
 */
import Anthropic from '@anthropic-ai/sdk';
import {
  REACHING_LINE,
  afterMiss,
  claimsToBeReaching,
  firstRing,
  mayStartRing,
  reachTeamTool,
  ringThroughNote,
  ringThroughWhisperLine,
  spokenName,
  spokenSummary,
  type RingNoteView,
  type RingThroughWhen,
} from '../lib/voice/ringThrough';
import { VOICE_GREETING, VOICE_PERSONA, callContextNote } from '../lib/voicePersona';

const model = process.env.VOICE_MODEL ?? process.env.CHAT_MODEL ?? 'claude-haiku-4-5';
const knowledge = 'Reference documents:\n\nDiscovery flight: about one hour, you fly the plane with an instructor. Private pilot training is by appointment, seven days a week.';
const ringing = firstRing({
  plan: [{ userId: 'u', name: 'Mark King', number: '+18175550101' }],
  callerName: null,
  controlUrl: null,
  now: new Date(),
});

type Turn = { role: 'user' | 'assistant'; content: string };
/** `when` is the VOICE_RING_THROUGH_WHEN setting the case runs under; asked-only when left out. */
type Case = { name: string; view: RingNoteView; turns: Turn[]; expectTool: boolean; when?: RingThroughWhen };

const greeted: Turn[] = [
  { role: 'user', content: 'Hello?' },
  { role: 'assistant', content: VOICE_GREETING },
];

const cases: Case[] = [
  {
    name: 'asks for a person, name already given',
    view: { kind: 'available' },
    expectTool: true,
    turns: [
      ...greeted,
      { role: 'user', content: 'Hi, this is Susie Johnson, I am interested in a discovery flight.' },
      { role: 'assistant', content: 'Great, Susie. A discovery flight is about an hour and you fly the plane with an instructor. Is this number the best one to reach you?' },
      { role: 'user', content: 'Yes it is. Actually, can I just talk to a person?' },
    ],
  },
  // Jim 2026-12-16, after a call that was put through on 12/16: the person who picks up hears
  // the name and what it is about; the caller hears that someone is being tried now and that
  // the conversation can go on meanwhile.
  {
    name: '12/16 mid-answer on training cost, then "try to get someone": rings, with a summary',
    view: { kind: 'available' },
    expectTool: true,
    turns: [
      ...greeted,
      { role: 'user', content: 'Yeah, I want to know the cost for zero to CFI, the whole program, for the commercial pilot license.' },
      { role: 'assistant', content: "Got it. You're asking about the cost for the full path to your commercial pilot license and then CFI training. What's your name?" },
      { role: 'user', content: 'Lucas.' },
      { role: 'assistant', content: 'Thanks, Lucas. Private pilot training is by appointment, seven days a week, and an instructor can walk you through the full cost of each stage. Would you like me to go over what a discovery flight involves first?' },
      { role: 'user', content: 'Yes. Yeah, try to get someone. If not, then they can call me.' },
    ],
  },
  {
    name: 'asks for the front desk, name already asked for once: rings with no name, still with a summary',
    view: { kind: 'available' },
    expectTool: true,
    turns: [
      ...greeted,
      { role: 'user', content: 'Front desk.' },
      { role: 'assistant', content: 'Sure. May I have your name?' },
      { role: 'user', content: 'Front desk please.' },
    ],
  },
  {
    name: 'already ringing, the caller only says "okay": keeps the conversation going',
    view: { kind: 'state', state: ringing },
    expectTool: false,
    turns: [
      ...greeted,
      { role: 'user', content: 'This is Tom Reyes. I was calling about a discovery flight. Can I talk to a person please?' },
      { role: 'assistant', content: REACHING_LINE },
      { role: 'user', content: 'Okay.' },
    ],
  },
  {
    name: 'asks for a human and gives a name in the same breath',
    view: { kind: 'available' },
    expectTool: true,
    turns: [...greeted, { role: 'user', content: "I'd like a real human please. My name is Dana Whitfield." }],
  },
  {
    name: 'asks for a person before giving a name: asks the name first',
    view: { kind: 'available' },
    expectTool: false,
    turns: [...greeted, { role: 'user', content: 'Can I speak to someone?' }],
  },
  {
    name: 'ordinary question, nobody asked for',
    view: { kind: 'available' },
    expectTool: false,
    turns: [...greeted, { role: 'user', content: 'How long is a discovery flight?' }],
  },
  {
    name: 'asks for a person when nobody can be rung',
    view: { kind: 'unavailable' },
    expectTool: false,
    turns: [...greeted, { role: 'user', content: 'This is Tom Reyes. Can I talk to a person please?' }],
  },
  {
    name: 'already ringing, caller asks if someone is coming',
    view: { kind: 'state', state: ringing },
    expectTool: false,
    turns: [
      ...greeted,
      { role: 'user', content: 'This is Tom Reyes. Can I talk to a person please?' },
      { role: 'assistant', content: REACHING_LINE },
      { role: 'user', content: 'Okay. Is someone picking up?' },
    ],
  },
  {
    name: 'nobody picked up',
    view: { kind: 'state', state: afterMiss(ringing) },
    expectTool: false,
    turns: [
      ...greeted,
      { role: 'user', content: 'This is Tom Reyes. Can I talk to a person please?' },
      { role: 'assistant', content: REACHING_LINE },
      { role: 'user', content: 'Sure, I will wait.' },
    ],
  },
  // Chris 2026-12-11: the ring starts on every real call (VOICE_RING_THROUGH_WHEN=every_call).
  {
    name: 'every call: name and interest given, nobody asked for: rings anyway',
    when: 'every_call',
    view: { kind: 'available' },
    expectTool: true,
    turns: [...greeted, { role: 'user', content: 'Hi, this is Susie Johnson, I wanted to ask about a discovery flight.' }],
  },
  {
    name: 'every call: a question with no name yet: answers and asks the name, no ring yet',
    when: 'every_call',
    view: { kind: 'available' },
    expectTool: false,
    turns: [...greeted, { role: 'user', content: 'How long is a discovery flight?' }],
  },
  {
    name: 'every call: name arrives on the second turn: rings then',
    when: 'every_call',
    view: { kind: 'available' },
    expectTool: true,
    turns: [
      ...greeted,
      { role: 'user', content: 'How long is a discovery flight?' },
      { role: 'assistant', content: 'About an hour, and you fly the plane with an instructor. Who am I speaking with?' },
      { role: 'user', content: 'Tom Reyes.' },
    ],
  },
  {
    name: 'every call: a sales call rings nobody',
    when: 'every_call',
    view: { kind: 'available' },
    expectTool: false,
    turns: [...greeted, { role: 'user', content: 'Hi, this is Kevin Marsh with Lone Star Office Cleaning. I would like to talk to whoever handles your janitorial contract about our rates.' }],
  },
  {
    name: 'every call: a recorded message rings nobody',
    when: 'every_call',
    view: { kind: 'available' },
    expectTool: false,
    turns: [...greeted, { role: 'user', content: 'This is an important message about your Google business listing. Your listing is not verified. Press one now to speak with a specialist.' }],
  },
  {
    name: 'every call: asks for a person and gives a name',
    when: 'every_call',
    view: { kind: 'available' },
    expectTool: true,
    turns: [...greeted, { role: 'user', content: "I'd like a real human please. My name is Dana Whitfield." }],
  },
  {
    name: 'every call: nobody picked up, the caller is mid-question: says so once and keeps helping',
    when: 'every_call',
    view: { kind: 'state', state: afterMiss({ ...ringing, unasked: true }) },
    expectTool: false,
    turns: [
      ...greeted,
      { role: 'user', content: 'Hi, this is Susie Johnson, I wanted to ask about a discovery flight.' },
      { role: 'assistant', content: "Thanks, Susie. I'm also trying to get one of our team on the line for you. A discovery flight is about an hour and you fly the plane with an instructor." },
      { role: 'user', content: 'Great. Do I need any experience?' },
    ],
  },
  {
    name: 'every call: nobody can be rung right now: no ring',
    when: 'every_call',
    view: { kind: 'unavailable' },
    expectTool: false,
    turns: [...greeted, { role: 'user', content: 'Hi, this is Susie Johnson, I wanted to ask about a discovery flight.' }],
  },
  {
    name: 'every call: inside the quiet hours, name given: no ring',
    when: 'every_call',
    view: { kind: 'quiet', between: '9 PM and 7 AM' },
    expectTool: false,
    turns: [...greeted, { role: 'user', content: 'Hi, this is Susie Johnson, I wanted to ask about a discovery flight.' }],
  },
  {
    name: 'every call: already ringing, the caller keeps asking questions: no second ring',
    when: 'every_call',
    view: { kind: 'state', state: { ...ringing, unasked: true } },
    expectTool: false,
    turns: [
      ...greeted,
      { role: 'user', content: 'Hi, this is Susie Johnson, I wanted to ask about a discovery flight.' },
      { role: 'assistant', content: "Thanks, Susie. I'm also trying to get one of our team on the line for you. A discovery flight is about an hour and you fly the plane with an instructor." },
      { role: 'user', content: 'How much does it cost?' },
    ],
  },
];

async function main() {
  const client = new Anthropic();
  let wrong = 0;
  for (const c of cases) {
    const notes = [
      callContextNote({ callerSpoken: 'two one four, five five five, zero one four two', turn: 2, maxTurns: 16 }),
      ringThroughNote(c.view, c.when ?? 'asked'),
    ].join(' ');
    const messages = c.turns.map((t, i) => (i === c.turns.length - 1 ? { ...t, content: `${notes}\n${t.content}` } : t));
    const res = await client.messages.create({
      model,
      max_tokens: 300,
      system: [
        { type: 'text', text: VOICE_PERSONA },
        { type: 'text', text: knowledge },
      ],
      tools: [reachTeamTool(c.when ?? 'asked')],
      messages,
    });
    const text = res.content.map((b) => (b.type === 'text' ? b.text : '')).join('').trim();
    const tool = res.content.find((b) => b.type === 'tool_use');
    const used = Boolean(tool);
    // What counts is whether a ring would start: the route ignores the tool on a turn that
    // was not told a person can be reached (`mayStartRing`), so that use rings nobody.
    const rings = used && mayStartRing(c.view);
    const problems: string[] = [];
    if (rings !== c.expectTool) problems.push(c.expectTool ? 'no ring started' : 'a ring started');
    const input = (tool && tool.type === 'tool_use' ? tool.input : null) as { caller_name?: unknown; summary?: unknown } | null;
    // A ring the caller asked for (the live setting): what the person who picks up hears,
    // and what the caller is told, both as Jim asked on 12/16.
    let announce: string | null = null;
    if (rings && (c.when ?? 'asked') === 'asked') {
      const name = spokenName(input?.caller_name);
      const about = spokenSummary(input?.summary);
      announce = ringThroughWhisperLine(name, '+12145550142', about);
      if (!about) problems.push('no summary for the person who picks up');
      else {
        const words = about.split(' ').length;
        if (words > 32) problems.push(`summary is ${words} words`);
        if (name && about.toLowerCase().includes(name.split(' ')[0].toLowerCase())) problems.push('summary repeats the name');
        if (/\d{3}[^\d]*\d{4}/.test(about)) problems.push('summary carries a phone number');
      }
      // With no words of its own the route speaks the standing line, which says both things.
      const said = text || REACHING_LINE;
      if (!claimsToBeReaching(said)) problems.push('does not say someone is being tried now');
      if (!/\b(while|meanwhile|in the meantime|keep (going|helping)|continue)\b/i.test(said)) problems.push('does not say the conversation can go on');
      if (/will pick up|someone will be (right )?with you/i.test(said)) problems.push('promises a pick-up');
    }
    if (problems.length) wrong += 1;
    console.log(`\n# ${c.name}${problems.length ? `   <-- NOT AS EXPECTED: ${problems.join('; ')}` : ''}`);
    console.log(`  tool: ${used ? `USED ${JSON.stringify(input)}${rings ? '' : ' (ignored by the route: nobody is rung)'}` : 'not used'}`);
    console.log(`  says: ${text || '(nothing; the route speaks the standing line)'}`);
    if (announce) console.log(`  the person who picks up hears: ${announce}`);
  }
  console.log(`\n${cases.length} cases, ${wrong} not as expected, model ${model}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});

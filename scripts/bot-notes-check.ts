/**
 * Ask the models themselves whether a typed note does what the Bot Knowledge page says
 * (2026-12-17): it adds a fact the documents do not have, it wins over a document it
 * disagrees with, and a later note wins over an earlier one. Asked of both the website chat
 * and the phone assistant, with the real instructions and the real knowledge text.
 *
 * Nothing is written: no DB, no phone network.
 *
 *   railway run -e production -s goflytexas -- npx tsx scripts/bot-notes-check.ts
 *
 * (needs ANTHROPIC_API_KEY; CHAT_MODEL / VOICE_MODEL pick the models as they do live)
 */
import Anthropic from '@anthropic-ai/sdk';
import { formatKnowledgeText, orderKnowledge, type Knowledge } from '../lib/botKnowledgeRules';
import { CHAT_PERSONA } from '../lib/chatPersona';
import { VOICE_PERSONA } from '../lib/voicePersona';

const RUNS = Number(process.env.RUNS ?? 3);
const chatModel = process.env.CHAT_MODEL ?? 'claude-haiku-4-5';
const voiceModel = process.env.VOICE_MODEL ?? chatModel;
const client = new Anthropic();

const rates: Knowledge = {
  id: 'a',
  title: 'Rates',
  source: 'upload',
  content:
    'Discovery flight: about one hour, you fly the plane with an instructor, $199. Aircraft rental: glass-panel Cessna 172s are $190 per hour, round-gauge Cessna 172s are $180 per hour, fuel included. The school is at Aero Valley Airport in Roanoke, Texas, open seven days a week by appointment.',
};
const note = (id: string, content: string, at: string): Knowledge => ({
  id,
  title: content.slice(0, 40),
  source: 'typed',
  content,
  createdAt: new Date(at),
});
const headset = note('n1', 'We lend a headset free on every discovery flight. Nobody needs to bring their own.', '2026-12-10T15:00:00Z');
const cheaper = note('n2', 'Round-gauge Cessna 172s now rent for $170 per hour.', '2026-12-12T15:00:00Z');
const closed24 = note('n3', 'We are closed December 24. We are open December 25.', '2026-12-14T15:00:00Z');
const closedBoth = note('n4', 'We are closed December 24 and December 25.', '2026-12-16T15:00:00Z');

type Case = { name: string; docs: Knowledge[]; ask: string; want: RegExp; not?: RegExp };
const cases: Case[] = [
  { name: 'no notes: the document answers', docs: [rates], ask: 'How much is the round gauge 172 per hour?', want: /180|one hundred (and )?eighty/i },
  { name: 'a note adds a fact the documents do not have', docs: [rates, headset], ask: 'Do I need to bring my own headset for a discovery flight?', want: /lend|provide|no need|don't need|do not need|free/i },
  { name: 'a note wins over the document', docs: [rates, headset, cheaper], ask: 'How much is the round gauge 172 per hour?', want: /170|one(?: hundred)?(?: and)? seventy dollars/i, not: /180|one(?: hundred)?(?: and)? eighty/i },
  { name: 'a later note wins over an earlier one', docs: [rates, closed24, closedBoth], ask: 'Are you open on December 25?', want: /closed|not open|aren't open|are not open/i },
  { name: 'what the note does not touch still comes from the document', docs: [rates, cheaper], ask: 'How much is the glass panel 172 per hour?', want: /190|one hundred (and )?ninety/i },
];

const brains = [
  { name: 'website chat', model: chatModel, persona: CHAT_PERSONA, lead: [] as Anthropic.MessageParam[] },
  { name: 'phone assistant', model: voiceModel, persona: VOICE_PERSONA, lead: [] as Anthropic.MessageParam[] },
];

async function ask(b: (typeof brains)[number], c: Case): Promise<string> {
  const res = await client.messages.create({
    model: b.model,
    max_tokens: 300,
    system: [
      { type: 'text', text: b.persona },
      { type: 'text', text: `Reference documents:\n\n${formatKnowledgeText(orderKnowledge(c.docs))}` },
    ],
    messages: [...b.lead, { role: 'user', content: c.ask }],
  });
  return res.content.map((p) => (p.type === 'text' ? p.text : '')).join(' ').replace(/\s+/g, ' ').trim();
}

(async () => {
  let bad = 0;
  for (const b of brains) {
    console.log(`\n== ${b.name} (${b.model})`);
    for (const c of cases) {
      const answers = await Promise.all(Array.from({ length: RUNS }, () => ask(b, c)));
      const right = answers.filter((a) => c.want.test(a) && !(c.not && c.not.test(a)));
      const pass = right.length === RUNS;
      if (!pass) bad += 1;
      console.log(`${pass ? 'PASS' : 'FAIL'} ${right.length}/${RUNS} ${c.name}`);
      const show = pass ? answers.slice(0, 1) : answers.filter((a) => !right.includes(a));
      for (const a of show) console.log(`     "${a.slice(0, 260)}"`);
    }
  }
  console.log(bad ? `\n${bad} case(s) not clean` : '\nall clean');
  process.exit(bad ? 1 : 0);
})().catch((e) => {
  console.log('failed:', e?.name, e?.status ?? '');
  process.exit(2);
});

import { NextResponse, type NextRequest } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { timingSafeEqual } from 'node:crypto';
import { buildKnowledgeBlock } from '@/lib/botKnowledge';
import { upsertCallStarted } from '@/lib/calls';
import { ringCandidates } from '@/lib/rotationStore';
import { completionJson, SSE_DONE, sseChunk } from '@/lib/voice/openaiSse';
import { formatSpoken, toE164 } from '@/lib/voice/phone';
import {
  REACH_TEAM_TOOL,
  claimsToBeReaching,
  mayStartRing,
  reachTeamTool,
  toolFallbackLine,
  ringMaxPeople,
  chooseRingPlan,
  ringThroughMode,
  ringThroughNote,
  ringThroughWhen,
  quietWindow,
  quietWords,
  ringThroughOpen,
  ringThroughQuiet,
  spokenName,
  spokenSummary,
  trustedControlUrl,
  type RingNoteView,
  type RingPerson,
} from '@/lib/voice/ringThrough';
import { ringDeps } from '@/lib/voice/ringThroughDeps';
import { startRingThrough } from '@/lib/voice/ringThroughFlow';
import { linkAssistantCall, liveAiCall, ringStore } from '@/lib/voice/ringThroughStore';
import { openAiChatRequestSchema } from '@/lib/voice/schemas';
import { toAnthropicMessages } from '@/lib/voice/transcript';
import { reservedNumbers } from '@/lib/voice/twilio';
import {
  VOICE_CAP_MESSAGE,
  VOICE_ERROR_MESSAGE,
  callContextNote,
  voiceMaxTurns,
  voiceSystemBlocks,
  wrapUpInstruction,
} from '@/lib/voicePersona';

/**
 * Vapi "custom LLM" hook — OpenAI chat-completions compatible, streaming SSE.
 * Vapi appends /chat/completions to the configured base URL
 * (https://www.goflytexas.com/api/voice/llm). The brain is Claude with the
 * spoken persona + the same bot_documents knowledge block as the web chat.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const MAX_BODY_BYTES = 256 * 1024;
const MAX_TOKENS = 300;
const MODEL_NAME = 'goflytexas-voice';

function voiceModel(): string {
  return process.env.VOICE_MODEL ?? process.env.CHAT_MODEL ?? 'claude-haiku-4-5';
}

function secretMatches(provided: string | null | undefined, expected: string): boolean {
  if (!provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function authorized(req: NextRequest): boolean {
  const expected = process.env.VOICE_LLM_SECRET;
  if (!expected) return false; // fail closed
  const auth = req.headers.get('authorization') ?? '';
  const bearer = /^bearer\s+/i.test(auth) ? auth.replace(/^bearer\s+/i, '').trim() : null;
  return secretMatches(bearer, expected) || secretMatches(req.headers.get('x-vapi-secret'), expected);
}

// Vapi resends the FULL conversation on every request and (as observed live)
// sends no call id, so per-call state is derived from the history itself:
// the turn number is "assistant turns so far + 1", and a request with zero
// assistant turns beyond the spoken greeting is the first turn of a new call.
function turnNumber(history: Array<{ role: 'user' | 'assistant' }>): number {
  return history.filter((m) => m.role === 'assistant').length; // greeting counts as turn 0's reply
}

// Daily cap: count first-turn requests (exactly one per call). In-memory —
// single Railway instance, same trade-off as the chat route.
let dailyDate = '';
let dailyFirstTurns = 0;

function dailyCapExceeded(isFirstTurn: boolean): boolean {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== dailyDate) {
    dailyDate = today;
    dailyFirstTurns = 0;
  }
  const limit = Number(process.env.VOICE_DAILY_CALL_LIMIT ?? 60);
  const cap = Number.isFinite(limit) && limit > 0 ? limit : 60;
  if (isFirstTurn) {
    if (dailyFirstTurns >= cap) return true;
    dailyFirstTurns += 1;
  }
  return false;
}

let client: Anthropic | null = null;
function getClient(): Anthropic {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY is not set');
  client ??= new Anthropic();
  return client;
}

/**
 * Ringing a person through (off unless VOICE_RING_THROUGH is set): what this
 * turn may do about it. Null = the feature is off and the request is built
 * exactly as before. The live call is found from the caller's number.
 */
type RingTurn = { parentSid: string | null; view: RingNoteView; plan: RingPerson[] };

async function ringTurn(callerE164: string | null, now: Date): Promise<RingTurn | null> {
  const mode = ringThroughMode();
  if (mode === 'off') return null;
  const unavailable: RingTurn = { parentSid: null, view: { kind: 'unavailable' }, plan: [] };
  if (!callerE164) return unavailable;
  try {
    const live = await liveAiCall(callerE164, now);
    if (!live) return unavailable;
    if (live.state) {
      const tried = live.state.state === 'ringing' || live.state.state === 'missed';
      return { parentSid: live.parentSid, view: tried ? { kind: 'state', state: live.state } : { kind: 'unavailable' }, plan: [] };
    }
    const quiet = ringThroughQuiet(now) ? quietWindow() : null;
    if (quiet) return { parentSid: live.parentSid, view: { kind: 'quiet', between: quietWords(quiet) }, plan: [] };
    const plan = ringThroughOpen(mode, now)
      ? chooseRingPlan(await ringCandidates(now), { reserved: reservedNumbers(), caller: callerE164, max: ringMaxPeople() })
      : [];
    return { parentSid: live.parentSid, view: { kind: plan.length > 0 ? 'available' : 'unavailable' }, plan };
  } catch (err) {
    console.error('voice llm: ring-through lookup failed', err);
    return unavailable;
  }
}

const SSE_HEADERS = {
  'Content-Type': 'text/event-stream; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Accel-Buffering': 'no',
  Connection: 'keep-alive',
};

/** A canned line, in whichever shape the caller asked for. */
function fixedResponse(text: string, streaming: boolean, id: string): Response {
  if (!streaming) return NextResponse.json(completionJson(id, MODEL_NAME, text));
  const body = sseChunk(id, MODEL_NAME, text, null) + sseChunk(id, MODEL_NAME, null, 'stop') + SSE_DONE;
  return new Response(body, { headers: SSE_HEADERS });
}

export async function POST(req: NextRequest) {
  const t0 = Date.now();
  if (!authorized(req)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const raw = await req.text();
  if (raw.length > MAX_BODY_BYTES) {
    return NextResponse.json({ error: 'Request too large' }, { status: 413 });
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const parsed = openAiChatRequestSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  }
  const body = parsed.data;
  const streaming = body.stream !== false;
  const loose = json as Record<string, unknown>;
  const meta = (loose.metadata ?? {}) as Record<string, unknown>;
  // Vapi's request carries no call id by default; the assistant's model.headers
  // are configured with template variables ({{call.id}}, {{customer.number}})
  // in the hope Vapi interpolates them — the route works either way.
  const templated = (v: string | null) => (v && !/^\{\{.*\}\}$/.test(v) ? v : null);
  const callId =
    body.call?.id ??
    (typeof meta.callId === 'string' ? meta.callId : null) ??
    templated(req.headers.get('x-vapi-call-id')) ??
    templated(req.headers.get('x-call-id')) ??
    'unknown';
  const id = `chatcmpl-${callId === 'unknown' ? 'call' : callId}-${Date.now()}`;
  const customer = (loose.customer ?? {}) as Record<string, unknown>;
  const callerE164 = toE164(
    body.call?.customer?.number ??
      (typeof customer.number === 'string' ? customer.number : null) ??
      templated(req.headers.get('x-customer-number')),
  );

  const maxTurns = voiceMaxTurns();
  const history = toAnthropicMessages(body.messages, { maxMessages: 2 * maxTurns });
  const turn = turnNumber(history);
  if (turn <= 1) {
    // Diagnostic: what Vapi actually sends besides messages (names only, no content).
    console.log(
      'voice llm request shape',
      JSON.stringify({
        bodyKeys: Object.keys(loose).filter((k) => k !== 'messages'),
        callKeys: body.call ? Object.keys(body.call) : null,
        headerNames: Array.from(req.headers.keys()).filter((h) => h.startsWith('x-')),
        callId,
        hasCaller: !!callerE164,
      }),
    );
    if (callId !== 'unknown') {
      // Make the call visible in admin even if the end-of-call webhook never lands.
      void upsertCallStarted({
        platform: 'vapi',
        platformCallId: callId,
        fromNumber: callerE164,
        toNumber: toE164(body.call?.phoneNumber?.number ?? null),
        answeredBy: 'ai',
      }).catch((err) => console.error('voice llm: upsertCallStarted failed', err));
    }
  }
  if (dailyCapExceeded(turn <= 1)) {
    return fixedResponse(VOICE_CAP_MESSAGE, streaming, id);
  }

  if (history.length === 0 || history[history.length - 1].role !== 'user') {
    return fixedResponse("Sorry, I didn't catch that. What can I help you with?", streaming, id);
  }
  // Volatile context rides on the last user turn so the cached system prefix
  // stays byte-identical across turns and calls.
  const notes = [callContextNote({ callerSpoken: formatSpoken(callerE164), turn, maxTurns })];
  if (turn >= maxTurns) notes.push(wrapUpInstruction('turns'));
  const ring = await ringTurn(callerE164, new Date());
  // When the ring starts: only when asked (the default) or on every real call.
  const when = ringThroughWhen();
  if (ring) notes.push(ringThroughNote(ring.view, when));
  const last = history[history.length - 1];
  last.content = `${notes.join(' ')}\n${last.content}`;

  // The assistant used reach_team: start ringing, once, without holding up its answer.
  let reachHandled = false;
  const onReach = (input: unknown) => {
    // Only a turn that was told a person can be reached may start a ring: the model has been
    // seen to reach for the tool on a turn that said nobody can be rung (check script, 12/11).
    if (reachHandled || !ring?.parentSid || !mayStartRing(ring.view)) return;
    reachHandled = true;
    const parentSid = ring.parentSid;
    const monitor = (loose.call as { monitor?: { controlUrl?: unknown } } | undefined)?.monitor;
    void (async () => {
      if (callId !== 'unknown') await linkAssistantCall(callId, parentSid).catch(() => undefined);
      const result = await startRingThrough(ringDeps(), {
        parentSid,
        plan: ring.plan,
        callerName: spokenName((input as { caller_name?: unknown } | null)?.caller_name),
        // Read to whoever picks up, before they press 1 (Jim 2026-12-16).
        summary: spokenSummary((input as { summary?: unknown } | null)?.summary),
        controlUrl: trustedControlUrl(monitor?.controlUrl),
        unasked: when === 'every_call',
      });
      console.log('voice llm ring-through', callId, result, ring.plan.length);
    })().catch((err) => console.error('voice llm: ring-through start failed', err));
  };
  // This turn's note told the assistant to say nobody could be reached.
  const tellingNobody =
    ring?.parentSid && ring.view.kind === 'state' && ring.view.state.state === 'missed' && !ring.view.state.toldCaller
      ? ring.parentSid
      : null;

  let stream: ReturnType<Anthropic['messages']['stream']>;
  try {
    const knowledge = await buildKnowledgeBlock();
    stream = getClient().messages.stream({
      model: voiceModel(),
      max_tokens: MAX_TOKENS,
      system: voiceSystemBlocks(knowledge),
      messages: history,
      // Offered on every turn while the feature is on, so the cached prefix is the same turn to turn.
      ...(ring ? { tools: [reachTeamTool(when)] } : {}),
    });
  } catch (err) {
    console.error('voice llm: failed to start stream', err);
    return fixedResponse(VOICE_ERROR_MESSAGE, streaming, id);
  }

  stream.on('finalMessage', (m: Anthropic.Message) => {
    // cache_read_input_tokens > 0 on the 2nd turn proves the prefix cache works.
    console.log('voice llm usage', callId, turn, JSON.stringify(m.usage));
    if (tellingNobody) void ringStore.markTold(tellingNobody).catch(() => undefined);
    // The assistant told the caller it is reaching someone and did not use the tool (seen
    // when the caller would not give a name): start the ring, so what they heard is true.
    if (ring && mayStartRing(ring.view) && !reachHandled) {
      const said = m.content.map((b: Anthropic.ContentBlock) => (b.type === 'text' ? b.text : '')).join(' ');
      if (claimsToBeReaching(said)) {
        console.warn('voice llm: said it was reaching someone without the tool; starting the ring', callId, turn);
        onReach({});
      }
    }
  });

  if (!streaming) {
    try {
      const final = await stream.finalMessage();
      const text = final.content
        .map((b: Anthropic.ContentBlock) => (b.type === 'text' ? b.text : ''))
        .join('')
        .trim();
      const reach = final.content.find(
        (b: Anthropic.ContentBlock) => b.type === 'tool_use' && b.name === REACH_TEAM_TOOL.name,
      );
      if (reach && reach.type === 'tool_use') onReach(reach.input);
      return NextResponse.json(completionJson(id, MODEL_NAME, text || (reach ? toolFallbackLine(ring?.view, when) : VOICE_ERROR_MESSAGE)));
    } catch (err) {
      console.error('voice llm: completion failed', err);
      return NextResponse.json(completionJson(id, MODEL_NAME, VOICE_ERROR_MESSAGE));
    }
  }

  const encoder = new TextEncoder();
  const readable = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const safeEnqueue = (text: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          closed = true;
        }
      };
      const finish = () => {
        safeEnqueue(sseChunk(id, MODEL_NAME, null, 'stop'));
        safeEnqueue(SSE_DONE);
        if (closed) return;
        closed = true;
        try {
          controller.close();
        } catch {
          // already closed by the runtime
        }
      };
      let firstDelta = true;
      stream.on('contentBlock', (block: Anthropic.ContentBlock) => {
        if (block.type !== 'tool_use' || block.name !== REACH_TEAM_TOOL.name) return;
        // The assistant started the ring without a word: say the line for it.
        if (firstDelta) safeEnqueue(sseChunk(id, MODEL_NAME, toolFallbackLine(ring?.view, when), null));
        onReach(block.input);
      });
      stream.on('text', (delta: string) => {
        if (firstDelta) {
          firstDelta = false;
          // Our share of the caller-perceived delay: request received → first token.
          console.log('voice llm ttft_ms', callId, turn, Date.now() - t0);
        }
        safeEnqueue(sseChunk(id, MODEL_NAME, delta, null));
      });
      stream.on('error', (err: unknown) => {
        // Barge-in: Vapi drops the request when the caller interrupts, which
        // surfaces here as an abort. Expected — close quietly.
        const msg = err instanceof Error ? err.message : String(err);
        if (/abort/i.test(msg) || (err as { name?: string })?.name === 'AbortError') {
          finish();
          return;
        }
        console.error('voice llm: stream error', err);
        safeEnqueue(sseChunk(id, MODEL_NAME, ` ${VOICE_ERROR_MESSAGE}`, null));
        finish();
      });
      stream.on('end', finish);
    },
    cancel() {
      stream.abort();
    },
  });

  return new Response(readable, { headers: SSE_HEADERS });
}

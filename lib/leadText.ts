import { eq } from 'drizzle-orm';
import { db } from './db';
import { users } from './db/schema';
import { toE164 } from './voice/phone';
import { reservedNumbers } from './voice/twilio';
import { TWILIO_API_BASE } from './voice/twilioRest';

/**
 * A text to the person a lead went to, saying only that a lead is in their
 * email (Jim 2026-12-01, item 10; Mark 11/27: "you have a GFT lead in your
 * email", no lead details). Off unless `LEAD_TEXT=on`.
 *
 * It cannot deliver until the texting registration is approved: every text the
 * account has sent so far came back undelivered. A failed text is logged and
 * never touches the lead or its email.
 */
type Env = Record<string, string | undefined>;

export const LEAD_TEXT_BODY = 'GoFlyTexas: you have a new lead in your email. Reply STOP to stop these texts.';

export function leadTextOn(env: Env = process.env): boolean {
  return (env.LEAD_TEXT ?? '').trim().toLowerCase() === 'on';
}

export type LeadTextPlan = { send: true; to: string; from: string; body: string } | { send: false; why: 'off' | 'no-cell' | 'no-sender' };

/** Whether a text goes, to which cell and from which of our numbers. Pure. */
export function leadTextPlan(cell: string | null | undefined, env: Env = process.env): LeadTextPlan {
  if (!leadTextOn(env)) return { send: false, why: 'off' };
  const from = toE164(env.LEAD_TEXT_FROM ?? null) ?? toE164(env.VOICE_TWILIO_NUMBER ?? null);
  if (!from) return { send: false, why: 'no-sender' };
  const to = toE164(cell ?? null);
  // One of our own lines is never a person's cell; texting it would loop back in.
  if (!to || reservedNumbers(env).has(to)) return { send: false, why: 'no-cell' };
  return { send: true, to, from, body: LEAD_TEXT_BODY };
}

/** One Twilio Messages request. Throws with Twilio's own reason when it is refused. */
export async function sendText(
  i: { to: string; from: string; body: string },
  env: Env = process.env,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const sid = env.TWILIO_ACCOUNT_SID;
  const token = env.TWILIO_AUTH_TOKEN;
  if (!sid || !token) throw new Error('twilio is not set up');
  const res = await fetchImpl(`${TWILIO_API_BASE}/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ To: i.to, From: i.from, Body: i.body }).toString(),
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`twilio Messages ${res.status}: ${detail.slice(0, 200)}`);
  }
}

/** Text the person the lead went to. Never throws: the lead and its email do not depend on it. */
export async function textLeadOwner(ownerId: string | null | undefined, env: Env = process.env): Promise<LeadTextPlan['send'] | 'failed'> {
  if (!ownerId || !leadTextOn(env)) return false;
  try {
    const [person] = await db.select({ phone: users.phone, disabled: users.disabled }).from(users).where(eq(users.id, ownerId)).limit(1);
    const plan = leadTextPlan(person && !person.disabled ? person.phone : null, env);
    if (!plan.send) return false;
    await sendText(plan, env);
    return true;
  } catch (err) {
    console.error('[lead text] not sent', err instanceof Error ? err.message : err);
    return 'failed';
  }
}

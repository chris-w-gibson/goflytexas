import type { NextRequest } from 'next/server';
import { revalidatePath } from 'next/cache';
import { callbackDeps } from '@/lib/voice/callbackDeps';
import { onDialDone } from '@/lib/voice/callbackFlow';
import { hangupTwiml } from '@/lib/voice/twilio';
import { readTwilioRequest, twimlError, xml } from '@/lib/voice/twilioRequest';

/**
 * <Dial action> of a callback: the dial to the customer is over. A miss is
 * noted on the lead and our person is told why; a conversation is stamped as
 * contact, and its notes follow when the recording callback has it transcribed.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const r = await readTwilioRequest(req);
  if (!r.ok) return twimlError(r);
  const p = r.params;
  if (!p.CallSid) return xml(hangupTwiml());
  const duration = Number(p.DialCallDuration);
  const out = await onDialDone(callbackDeps(), {
    callSid: p.CallSid,
    dialStatus: p.DialCallStatus,
    durationSec: Number.isFinite(duration) ? duration : null,
    dialCallSid: p.DialCallSid ?? null,
  }).catch((err) => {
    console.error('callback done failed', err);
    return hangupTwiml();
  });
  revalidatePath('/admin');
  revalidatePath('/admin/leads');
  revalidatePath('/admin/calls');
  return xml(out);
}

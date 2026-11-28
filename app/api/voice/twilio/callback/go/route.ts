import type { NextRequest } from 'next/server';
import { callbackDeps } from '@/lib/voice/callbackDeps';
import { onPressedOne } from '@/lib/voice/callbackFlow';
import { hangupTwiml } from '@/lib/voice/twilio';
import { readTwilioRequest, twimlError, xml } from '@/lib/voice/twilioRequest';

/**
 * Our person's keypress on a callback. A 1 dials the customer from our number,
 * recorded on two channels; anything else hangs up with nobody dialed.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const r = await readTwilioRequest(req);
  if (!r.ok) return twimlError(r);
  const callSid = r.params.CallSid;
  if (!callSid) return xml(hangupTwiml());
  const out = await onPressedOne(callbackDeps(), { callSid, digits: r.params.Digits ?? '' }).catch((err) => {
    console.error('callback go failed', err);
    return hangupTwiml();
  });
  return xml(out);
}

import type { NextRequest } from 'next/server';
import { callbackDeps } from '@/lib/voice/callbackDeps';
import { onStaffAnswered } from '@/lib/voice/callbackFlow';
import { hangupTwiml } from '@/lib/voice/twilio';
import { readTwilioRequest, twimlError, xml } from '@/lib/voice/twilioRequest';

/**
 * A callback through our line: our person picked up their cell. They hear who
 * we are about to call and press 1; the customer is not dialed before that.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const r = await readTwilioRequest(req);
  if (!r.ok) return twimlError(r);
  const callSid = r.params.CallSid;
  if (!callSid) return xml(hangupTwiml());
  const out = await onStaffAnswered(callbackDeps(), callSid).catch((err) => {
    console.error('callback connect failed', err);
    return hangupTwiml();
  });
  return xml(out);
}

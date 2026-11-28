import type { NextRequest } from 'next/server';
import { callbackDeps } from '@/lib/voice/callbackDeps';
import { onStaffLegEnded } from '@/lib/voice/callbackFlow';
import { empty, readTwilioRequest } from '@/lib/voice/twilioRequest';

/**
 * Status callback of the call to our person's cell on a callback. A cell that
 * never picked up, or picked up and pressed nothing, closes the callback with
 * nobody dialed. A callback that reached the customer is left to its own
 * dial result and recording.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const r = await readTwilioRequest(req);
  if (!r.ok) return empty(r.status);
  const callSid = r.params.CallSid;
  if (callSid) {
    await onStaffLegEnded(callbackDeps(), callSid).catch((err) => console.error('callback status failed', err));
  }
  return empty(204);
}

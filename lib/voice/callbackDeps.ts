import { callbackOn } from './callback';
import type { CallbackDeps } from './callbackFlow';
import { callbackStore } from './callbackStore';
import { toE164 } from './phone';
import { reservedNumbers } from './twilio';
import { publicBaseUrl } from './twilioRequest';
import { twilioRestFromEnv } from './twilioRest';

/** The real storage and phone network for a callback through our line. */
export function callbackDeps(env: Record<string, string | undefined> = process.env): CallbackDeps {
  return {
    on: callbackOn(env),
    store: callbackStore,
    twilio: twilioRestFromEnv(env),
    baseUrl: publicBaseUrl(env),
    from: toE164(env.VOICE_TWILIO_NUMBER ?? null),
    reserved: reservedNumbers(env),
    voice: env.VOICE_WHISPER_VOICE || undefined,
    now: () => new Date(),
  };
}

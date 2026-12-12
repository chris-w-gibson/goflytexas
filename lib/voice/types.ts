/**
 * Shared types for the AI phone agent + Twilio switchboard. Kept
 * dependency-free so the DB schema, pure helpers and tests can all import them.
 */

export type TranscriptTurn = {
  role: 'user' | 'assistant';
  text: string;
  /** Seconds from call start, when the platform provides it. */
  at?: number;
};

export const CALL_INTERESTS = [
  'discovery',
  'private',
  'instrument',
  'commercial',
  'rental',
  'tour',
  'ferry',
  'insurance',
  'biennial',
  'other',
] as const;
export type CallInterest = (typeof CALL_INTERESTS)[number];

export type CallExtraction = {
  /** 2–3 sentences, third person, written for the owner. */
  summary: string;
  callerName: string | null;
  /** E.164 when the caller gave a number different from caller ID; else null. */
  callbackPhone: string | null;
  interest: CallInterest | null;
  preferredTime: string | null;
  spam: boolean;
  spamReason: string | null;
  /** Human-answered calls only: promises, open items, things to schedule. */
  followUps?: string[];
  /** One line if a flight/lesson/visit was agreed with a day or time. */
  booking?: string | null;
  /** The caller said they do not want to be called back: a soft lead (Jim 2026-12-01). */
  noCallback?: boolean;
  /**
   * The team owes this caller a call: they asked for one or for a person, wanted to book, or
   * the assistant promised one. False = the assistant settled it. It words the soft-lead
   * email; it does not decide the list (2026-12-11). Missing on calls read before that date
   * and when the model was not asked.
   */
  callbackWanted?: boolean;
};

/** Who ended up talking to the caller. */
export type AnsweredBy = 'human' | 'ai' | 'none';

export type CallStatus =
  | 'received'
  | 'processed'
  | 'no_message'
  | 'spam'
  | 'failed'
  // A call from one of our own phones: kept for listening back, never a lead.
  | 'test'
  // Twilio switchboard parent rows
  | 'ringing'
  | 'answered'
  | 'forwarded_to_ai'
  | 'passthrough';

export const TERMINAL_CALL_STATUSES: ReadonlySet<CallStatus> = new Set<CallStatus>([
  'processed',
  'no_message',
  'spam',
  'test',
]);

export type TranscriptionStatus = 'pending' | 'running' | 'done' | 'failed';

export type VoicePlatform = 'vapi' | 'retell' | 'twilio';

export type NormalizedCallEnd = {
  platform: VoicePlatform;
  platformCallId: string;
  fromNumber: string | null;
  toNumber: string | null;
  forwardedFrom: string | null;
  startedAt: Date | null;
  endedAt: Date | null;
  durationSec: number | null;
  endedReason: string | null;
  recordingUrl: string | null;
  transcript: TranscriptTurn[];
  platformSummary: string | null;
  answeredBy: AnsweredBy;
  answeredByName: string | null;
  /** Twilio CallSid of the parent leg when the platform reports it. */
  parentCallId: string | null;
};

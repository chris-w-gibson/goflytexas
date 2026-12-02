import { NextResponse, type NextRequest } from 'next/server';
import { claimFollowUpReminder, findDueFollowUps, latestLeadNote, releaseFollowUpReminder } from '@/lib/leads';
import { sendFollowUpReminder } from '@/lib/email';
import { ownerOf } from '@/lib/rotationStore';
import { sendDueFollowUps } from '@/lib/followUpSweep';

/**
 * Follow-up reminders (Jim 2026-12-02): emails each lead whose follow-up time
 * has come back to whoever holds it. Run hourly by the voice-sweep workflow,
 * same CRON_SECRET pattern as the other two; a reminder goes out on the run
 * before its time. Safe to run more often: each reminder is sent once.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

function authorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const header = req.headers.get('authorization');
  if (header === `Bearer ${secret}`) return true;
  return req.nextUrl.searchParams.get('key') === secret;
}

function run() {
  return sendDueFollowUps(new Date(), {
    due: (until) => findDueFollowUps(until),
    claim: claimFollowUpReminder,
    release: releaseFollowUpReminder,
    owner: ownerOf,
    lastNote: latestLeadNote,
    send: sendFollowUpReminder,
  });
}

export async function GET(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  return NextResponse.json({ ok: true, ...(await run()) });
}

export async function POST(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  return NextResponse.json({ ok: true, ...(await run()) });
}

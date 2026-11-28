import { and, eq, gte, isNull, or } from 'drizzle-orm';
import { db } from '@/lib/db';
import { calls, leads, users } from '@/lib/db/schema';
import { addLeadNote, markContactedAt } from '@/lib/leads';
import type { CallbackStaff } from './callback';
import type { CallbackStore } from './callbackFlow';

/** Callback rows are ours alone: every write names `direction = 'out'`, so an inbound call can never be moved by these. */
const out = (callSid: string) => and(eq(calls.platformCallId, callSid), eq(calls.direction, 'out'));

export const callbackStore: CallbackStore = {
  async create(i) {
    await db
      .insert(calls)
      .values({
        platform: 'twilio',
        platformCallId: i.callSid,
        direction: 'out',
        leadId: i.leadId,
        fromNumber: i.staffPhone,
        toNumber: i.customer,
        startedAt: i.now,
        status: 'ringing',
        answeredBy: 'human',
        answeredByName: i.staffName,
        updatedAt: i.now,
      })
      .onConflictDoNothing();
  },

  async live(leadId, since) {
    const [row] = await db
      .select({ id: calls.id })
      .from(calls)
      .where(
        and(
          eq(calls.leadId, leadId),
          eq(calls.direction, 'out'),
          // Ringing our person, or talking: a conversation that has ended is only waiting for its recording.
          or(eq(calls.status, 'ringing'), and(eq(calls.status, 'answered'), isNull(calls.endedAt))),
          gte(calls.createdAt, since),
        ),
      )
      .limit(1);
    return !!row;
  },

  async get(callSid) {
    const [row] = await db.select().from(calls).where(out(callSid)).limit(1);
    return row;
  },

  async pressedOne(callSid, now) {
    const [row] = await db
      .update(calls)
      .set({ status: 'answered', updatedAt: now })
      .where(and(out(callSid), eq(calls.status, 'ringing')))
      .returning();
    return row;
  },

  async notTaken(callSid, now) {
    const [row] = await db
      .update(calls)
      .set({ status: 'no_message', endedAt: now, endedReason: 'callback:not-taken', updatedAt: now })
      .where(and(out(callSid), eq(calls.status, 'ringing')))
      .returning({ id: calls.id });
    return !!row;
  },

  async talked(callSid, i) {
    const [row] = await db
      .update(calls)
      .set({
        endedAt: i.now,
        durationSec: i.durationSec,
        endedReason: 'callback:completed',
        dialCallSid: i.dialCallSid,
        updatedAt: i.now,
      })
      .where(and(out(callSid), eq(calls.status, 'answered')))
      .returning();
    return row;
  },

  async missed(callSid, i) {
    const [row] = await db
      .update(calls)
      .set({
        status: 'no_message',
        endedAt: i.now,
        endedReason: `callback:${i.end}`,
        dialCallSid: i.dialCallSid,
        updatedAt: i.now,
      })
      .where(and(out(callSid), eq(calls.status, 'answered')))
      .returning();
    return row;
  },

  async legEnded(callSid, now) {
    await db
      .update(calls)
      .set({ endedAt: now, updatedAt: now })
      .where(and(out(callSid), eq(calls.status, 'answered'), isNull(calls.endedAt)));
  },

  async leadName(leadId) {
    const [row] = await db.select({ name: leads.name }).from(leads).where(eq(leads.id, leadId)).limit(1);
    return row?.name ?? null;
  },

  async note(leadId, authorName, body) {
    await addLeadNote({ leadId, authorName, body });
  },

  async contacted(leadId, at) {
    await markContactedAt(leadId, at);
  },
};

/** The person a callback rings: a user who can still sign in, with the cell on their row. */
export async function callbackStaff(userId: string | null | undefined): Promise<CallbackStaff | null> {
  if (!userId) return null;
  const [row] = await db
    .select({ id: users.id, name: users.name, phone: users.phone, disabled: users.disabled })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return row && !row.disabled ? { userId: row.id, name: row.name, phone: row.phone } : null;
}

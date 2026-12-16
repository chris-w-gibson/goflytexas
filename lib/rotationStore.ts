import { and, asc, desc, eq, gte, inArray, isNotNull, ne, sql } from 'drizzle-orm';
import { db } from './db';
import { leadNotes, leads, rotationDaysOff, rotationState, users, type Lead } from './db/schema';
import {
  AI_NOTE_AUTHOR,
  afterTakenCall,
  everyoneComingUp,
  moved,
  nextLead,
  orderForNewcomer,
  turnBackForJunk,
  turnGivenBack,
  withMakeUp,
  withoutMakeUp,
  type DayOff,
  type LeadOwner,
  type Pointer,
  type RotationPerson,
} from './rotation';
import { localDay } from './voice/onCall';

type Env = Record<string, string | undefined>;

/** The Central day the rotation reads days off against. */
export function rotationDay(now: Date, env: Env = process.env): string {
  return localDay(now, env.VOICE_TZ ?? 'America/Chicago').day;
}

type Reader = Pick<typeof db, 'select'>;

async function peopleIn(reader: Reader): Promise<RotationPerson[]> {
  const rows = await reader
    .select({ id: users.id, name: users.name, email: users.email, order: users.rotationOrder })
    .from(users)
    .where(and(eq(users.inRotation, true), eq(users.disabled, false)));
  return rows.map((r) => ({ ...r, order: r.order ?? 0 }));
}

async function daysOffFrom(reader: Reader, day: string): Promise<DayOff[]> {
  return reader
    .select({
      id: rotationDaysOff.id,
      userId: rotationDaysOff.userId,
      startDay: rotationDaysOff.startDay,
      endDay: rotationDaysOff.endDay,
      note: rotationDaysOff.note,
    })
    .from(rotationDaysOff)
    .where(gte(rotationDaysOff.endDay, day))
    .orderBy(asc(rotationDaysOff.startDay));
}

const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((id): id is string => typeof id === 'string') : []);

/**
 * Where the list stands: who got the last lead, the turns owed by people who took a call
 * out of turn, and the turns to make up for people whose lead went to someone else.
 */
async function stateOf(reader: Reader): Promise<{
  pointer: Pointer;
  owed: string[];
  makeUp: string[];
  /** The soft-lead list: its own place, and its own turns to make up (a junk soft lead). */
  softPointer: Pointer;
  softMakeUp: string[];
}> {
  const [row] = await reader.select().from(rotationState).where(eq(rotationState.id, 1)).limit(1);
  return {
    pointer: { userId: row?.lastUserId ?? null, position: row?.lastPosition ?? null },
    owed: ids(row?.owedSkips),
    makeUp: ids(row?.makeUp),
    softPointer: { userId: row?.softLastUserId ?? null, position: row?.softLastPosition ?? null },
    softMakeUp: ids(row?.softMakeUp),
  };
}

export type RotationView = {
  people: RotationPerson[];
  /** Days off that are running or still to come. */
  daysOff: DayOff[];
  pointer: Pointer;
  /** A user id once per turn owed (a call taken out of turn). */
  owed: string[];
  /** A user id once per turn to make up (their lead went to whoever took the caller's next call). */
  makeUp: string[];
  /** The same for the soft-lead list (a soft lead that was junk). */
  softMakeUp: string[];
  /** People with a login who are not in the rotation. */
  others: { id: string; name: string; email: string }[];
};

/** Everything the On call page shows. */
export async function loadRotation(day: string): Promise<RotationView> {
  const [people, daysOff, { pointer, owed, makeUp, softMakeUp }, others] = await Promise.all([
    peopleIn(db),
    daysOffFrom(db, day),
    stateOf(db),
    db
      .select({ id: users.id, name: users.name, email: users.email })
      .from(users)
      .where(and(eq(users.inRotation, false), eq(users.disabled, false)))
      .orderBy(asc(users.name)),
  ]);
  return { people, daysOff, pointer, owed, makeUp, softMakeUp, others };
}

/**
 * Give a lead to the next person in the rotation and move the list on.
 * The state row is locked for the length of the hand-out, so two leads that
 * arrive together go to two different people. Null = nobody could take it
 * (empty list, or everyone off today): the lead stays with the shared inbox.
 */
export async function handOutLead(leadId: string, now: Date = new Date()): Promise<LeadOwner | null> {
  const day = rotationDay(now);
  return db.transaction(async (tx) => {
    await tx.insert(rotationState).values({ id: 1 }).onConflictDoNothing();
    await tx.execute(sql`select id from rotation_state where id = 1 for update`);
    const [people, daysOff, state] = await Promise.all([peopleIn(tx), daysOffFrom(tx, day), stateOf(tx)]);
    // Someone with a turn to make up goes first (Jim 2026-12-15); someone who took a caller
    // out of turn is passed over, once per turn owed (Jim 2026-12-01).
    const next = nextLead(people, state, day, daysOff);
    const person = next.person;
    if (!person) return null;
    await tx.update(leads).set({ ownerId: person.id, assignedAt: now, updatedAt: now }).where(eq(leads.id, leadId));
    await tx
      .update(rotationState)
      .set({
        lastUserId: next.pointer.userId,
        lastPosition: next.pointer.position,
        owedSkips: next.owed,
        makeUp: next.makeUp,
        updatedAt: now,
      })
      .where(eq(rotationState.id, 1));
    return { id: person.id, name: person.name, email: person.email };
  });
}

/**
 * Give a soft lead (a call the phone assistant handled: Jim 2026-12-01,
 * widened 12-11) to the next person on the soft-lead rotation: the same
 * people in the same order, with its own place in the list, so a soft lead
 * never uses anyone's turn for a real one. Turns owed do not apply here; someone
 * whose soft lead was junk goes first (Jim 2026-12-16).
 */
export async function handOutSoftLead(leadId: string, now: Date = new Date()): Promise<LeadOwner | null> {
  const day = rotationDay(now);
  return db.transaction(async (tx) => {
    await tx.insert(rotationState).values({ id: 1 }).onConflictDoNothing();
    await tx.execute(sql`select id from rotation_state where id = 1 for update`);
    const [people, daysOff, state] = await Promise.all([peopleIn(tx), daysOffFrom(tx, day), stateOf(tx)]);
    const next = nextLead(people, { pointer: state.softPointer, owed: [], makeUp: state.softMakeUp }, day, daysOff);
    const person = next.person;
    if (!person) return null;
    await tx.update(leads).set({ ownerId: person.id, assignedAt: now, updatedAt: now }).where(eq(leads.id, leadId));
    await tx
      .update(rotationState)
      .set({
        softLastUserId: next.pointer.userId,
        softLastPosition: next.pointer.position,
        softMakeUp: next.makeUp,
        updatedAt: now,
      })
      .where(eq(rotationState.id, 1));
    return { id: person.id, name: person.name, email: person.email };
  });
}

export async function handOutSoftLeadSafely(leadId: string, now: Date = new Date()): Promise<LeadOwner | null> {
  try {
    return await handOutSoftLead(leadId, now);
  } catch (err) {
    console.error('[rotation] soft-lead hand-out failed; the lead goes to the shared inbox', err);
    return null;
  }
}

/**
 * The hand-out must never cost a lead: if it fails, the lead is already saved
 * and its email goes to the shared inbox the way it did before the rotation.
 */
export async function handOutLeadSafely(leadId: string, now: Date = new Date()): Promise<LeadOwner | null> {
  try {
    return await handOutLead(leadId, now);
  } catch (err) {
    console.error('[rotation] hand-out failed; the lead goes to the shared inbox', err);
    return null;
  }
}

/**
 * The lead belongs to the person who took the call (a caller rung through to
 * them). If it was their turn, that was their turn and the list moves on. If
 * it was not (the person who was up did not pick up), the list stays where it
 * is, so that person is still next, and the one who took the call is passed
 * over when their own turn comes (Jim 2026-12-01). Null when that person can
 * no longer hold a lead; the caller of this then hands it out the usual way.
 *
 * `makeUpFor`: the lead had already gone to this person on the rotation and is
 * moving off them (the caller rang again and somebody else took it). Their turn
 * bought them nothing, so they get the next lead ahead of the list (Jim 2026-12-15).
 */
export async function giveLeadTo(
  leadId: string,
  userId: string,
  now: Date = new Date(),
  opts: { makeUpFor?: string | null } = {},
): Promise<LeadOwner | null> {
  const day = rotationDay(now);
  return db.transaction(async (tx) => {
    await tx.insert(rotationState).values({ id: 1 }).onConflictDoNothing();
    await tx.execute(sql`select id from rotation_state where id = 1 for update`);
    const [person] = await tx
      .select({ id: users.id, name: users.name, email: users.email, disabled: users.disabled })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!person || person.disabled) return null;
    await tx.update(leads).set({ ownerId: person.id, assignedAt: now, updatedAt: now }).where(eq(leads.id, leadId));
    const [people, daysOff, state] = await Promise.all([peopleIn(tx), daysOffFrom(tx, day), stateOf(tx)]);
    // The taker's turn is settled against the list as it stood; only then is the turn to make up added.
    const after = afterTakenCall(people, state.pointer, day, daysOff, state.owed, person.id, state.makeUp);
    const makeUp =
      opts.makeUpFor && opts.makeUpFor !== person.id ? withMakeUp(people, after.makeUp, opts.makeUpFor) : after.makeUp;
    await tx
      .update(rotationState)
      .set({
        lastUserId: after.pointer.userId,
        lastPosition: after.pointer.position,
        owedSkips: after.owed,
        makeUp,
        updatedAt: now,
      })
      .where(eq(rotationState.id, 1));
    return { id: person.id, name: person.name, email: person.email };
  });
}

export async function giveLeadToSafely(
  leadId: string,
  userId: string,
  now: Date = new Date(),
  opts: { makeUpFor?: string | null } = {},
): Promise<LeadOwner | null> {
  try {
    return await giveLeadTo(leadId, userId, now, opts);
  } catch (err) {
    console.error('[rotation] could not give the lead to the person who took the call', err);
    return null;
  }
}

export type JunkResult = {
  /** False when the lead was already marked (a second press, a page sent twice): nothing was done. */
  marked: boolean;
  /** Whose turn was given back and on which list; null when no turn was used or they left the rotation. */
  back: { name: string; list: 'regular' | 'soft' } | null;
};

/**
 * Mark a lead as junk (Jim 2026-12-16): it is archived, and whoever it went to gets the
 * turn back. One locked transaction, and only the press that sets `junk_at` gives the
 * turn back, so a form sent twice cannot hand out two turns.
 */
export async function markLeadJunk(leadId: string, now: Date = new Date()): Promise<JunkResult> {
  return db.transaction(async (tx) => {
    await tx.insert(rotationState).values({ id: 1 }).onConflictDoNothing();
    await tx.execute(sql`select id from rotation_state where id = 1 for update`);
    const [lead] = await tx
      .update(leads)
      .set({ junkAt: now, archivedAt: sql`coalesce(${leads.archivedAt}, ${now})`, updatedAt: now })
      .where(and(eq(leads.id, leadId), sql`${leads.junkAt} is null`))
      .returning({ ownerId: leads.ownerId, source: leads.source, soft: leads.soft });
    if (!lead) return { marked: false, back: null };
    const turn = turnBackForJunk(lead);
    if (!turn) return { marked: true, back: null };
    const [people, state] = await Promise.all([peopleIn(tx), stateOf(tx)]);
    const person = people.find((p) => p.id === turn.userId);
    if (!person) return { marked: true, back: null };
    if (turn.list === 'soft') {
      await tx
        .update(rotationState)
        .set({ softMakeUp: withMakeUp(people, state.softMakeUp, person.id), updatedAt: now })
        .where(eq(rotationState.id, 1));
    } else {
      const after = turnGivenBack(people, state, person.id);
      await tx
        .update(rotationState)
        .set({ owedSkips: after.owed, makeUp: after.makeUp, updatedAt: now })
        .where(eq(rotationState.id, 1));
    }
    return { marked: true, back: { name: person.name, list: turn.list } };
  });
}

/**
 * "Not junk": the mark and the archive come off, and the turn that was given back is taken
 * away again if it has not been used. False when the lead was not marked.
 */
export async function clearLeadJunk(leadId: string, now: Date = new Date()): Promise<boolean> {
  return db.transaction(async (tx) => {
    await tx.insert(rotationState).values({ id: 1 }).onConflictDoNothing();
    await tx.execute(sql`select id from rotation_state where id = 1 for update`);
    const [lead] = await tx
      .update(leads)
      .set({ junkAt: null, archivedAt: null, updatedAt: now })
      .where(and(eq(leads.id, leadId), isNotNull(leads.junkAt)))
      .returning({ ownerId: leads.ownerId, source: leads.source, soft: leads.soft });
    if (!lead) return false;
    const turn = turnBackForJunk(lead);
    if (!turn) return true;
    const state = await stateOf(tx);
    await tx
      .update(rotationState)
      .set(
        turn.list === 'soft'
          ? { softMakeUp: withoutMakeUp(state.softMakeUp, turn.userId), updatedAt: now }
          : { makeUp: withoutMakeUp(state.makeUp, turn.userId), updatedAt: now },
      )
      .where(eq(rotationState.id, 1));
    return true;
  });
}

/**
 * The people who could be rung right now, in the order their turns come, each
 * once, with the cell saved on their user (null when none is saved).
 */
export async function ringCandidates(now: Date = new Date()): Promise<{ id: string; name: string; phone: string | null }[]> {
  const day = rotationDay(now);
  const [people, daysOff, state, cells] = await Promise.all([
    peopleIn(db),
    daysOffFrom(db, day),
    stateOf(db),
    db.select({ id: users.id, phone: users.phone }).from(users).where(eq(users.inRotation, true)),
  ]);
  const cellOf = new Map(cells.map((c) => [c.id, c.phone]));
  // Whoever gets the next lead is rung first: someone making up a turn, then the list in order.
  const first = nextLead(people, state, day, daysOff).person;
  const order = everyoneComingUp(people, state.pointer, day, daysOff);
  const rung = first ? [first, ...order.filter((p) => p.id !== first.id)] : order;
  return rung.map((p) => ({ id: p.id, name: p.name, phone: cellOf.get(p.id) ?? null }));
}

/** Who a lead went to, when that person can still be written to. */
export async function ownerOf(lead: Pick<Lead, 'ownerId'>): Promise<LeadOwner | null> {
  if (!lead.ownerId) return null;
  const [row] = await db
    .select({ id: users.id, name: users.name, email: users.email, disabled: users.disabled })
    .from(users)
    .where(eq(users.id, lead.ownerId))
    .limit(1);
  return row && !row.disabled ? { id: row.id, name: row.name, email: row.email } : null;
}

/** Hand a lead to a named person (or to nobody). The rotation does not move. */
export async function setLeadOwner(leadId: string, userId: string | null): Promise<void> {
  const now = new Date();
  await db
    .update(leads)
    .set({ ownerId: userId, assignedAt: userId ? now : null, updatedAt: now })
    .where(eq(leads.id, leadId));
}

export async function addToRotation(userId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const people = await peopleIn(tx);
    if (people.some((p) => p.id === userId)) return;
    // Someone switched off for a while may still hold an order; newcomers go to the end of everyone's.
    const [{ max }] = await tx
      .select({ max: sql<number>`coalesce(max(${users.rotationOrder}), 0)::int` })
      .from(users);
    const order = Math.max(orderForNewcomer(people), max + 1);
    await tx
      .update(users)
      .set({ inRotation: true, rotationOrder: order, updatedAt: new Date() })
      .where(eq(users.id, userId));
  });
}

/** Out of the rotation. Their order number stays, so the list carries on from their place. */
export async function removeFromRotation(userId: string): Promise<void> {
  await db.update(users).set({ inRotation: false, updatedAt: new Date() }).where(eq(users.id, userId));
}

export async function moveInRotation(userId: string, direction: 'up' | 'down'): Promise<void> {
  await db.transaction(async (tx) => {
    for (const row of moved(await peopleIn(tx), userId, direction)) {
      await tx.update(users).set({ rotationOrder: row.order, updatedAt: new Date() }).where(eq(users.id, row.id));
    }
  });
}

export async function addDayOff(input: {
  userId: string;
  startDay: string;
  endDay: string;
  note: string | null;
}): Promise<void> {
  await db.insert(rotationDaysOff).values(input);
}

export async function removeDayOff(id: string): Promise<void> {
  await db.delete(rotationDaysOff).where(eq(rotationDaysOff.id, id));
}

export type HandOut = { leadId: string; leadName: string; source: string; assignedAt: Date; ownerName: string };

/** The latest leads that went to a person, newest first. */
export async function recentHandOuts(limit = 8): Promise<HandOut[]> {
  const rows = await db
    .select({
      leadId: leads.id,
      leadName: leads.name,
      source: leads.source,
      assignedAt: leads.assignedAt,
      ownerName: users.name,
    })
    .from(leads)
    .innerJoin(users, eq(users.id, leads.ownerId))
    .where(isNotNull(leads.assignedAt))
    .orderBy(desc(leads.assignedAt))
    .limit(limit);
  return rows.map((r) => ({ ...r, assignedAt: r.assignedAt! }));
}

/** Names for the "Went to" column and its filter: everyone who holds a lead or is in the rotation. */
export async function ownerNames(): Promise<Map<string, string>> {
  const rows = await db.select({ id: users.id, name: users.name }).from(users);
  return new Map(rows.map((r) => [r.id, r.name]));
}

/** The latest note a person wrote on each of these leads. */
export async function lastHumanNotes(
  leadIds: string[],
): Promise<Map<string, { authorName: string; body: string }>> {
  if (leadIds.length === 0) return new Map();
  const rows = await db
    .selectDistinctOn([leadNotes.leadId], {
      leadId: leadNotes.leadId,
      authorName: leadNotes.authorName,
      body: leadNotes.body,
    })
    .from(leadNotes)
    .where(and(inArray(leadNotes.leadId, leadIds), ne(leadNotes.authorName, AI_NOTE_AUTHOR)))
    .orderBy(leadNotes.leadId, desc(leadNotes.createdAt));
  return new Map(rows.map((r) => [r.leadId, { authorName: r.authorName, body: r.body }]));
}

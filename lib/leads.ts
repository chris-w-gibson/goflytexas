import { and, desc, eq, gt, ilike, inArray, isNotNull, isNull, lte, notInArray, or, sql } from 'drizzle-orm';
import { db } from './db';
import { emailEvents, leadNotes, leads, type Lead, type NewLead } from './db/schema';
import { NON_SALES_INTERESTS } from '@/lib/constants';
import { phoneSearchDigits, WEEKLY_EMAIL_STATUSES } from './leadFilters';
import {
  dueFollowupStep,
  FOLLOWUP_MAX_AGE_DAYS,
  parseFollowupSchedule,
} from './followup';

export type LeadStatus = Lead['status'];

export async function createLead(input: NewLead): Promise<Lead> {
  const [row] = await db.insert(leads).values(input).returning();
  return row;
}

export async function listLeads(opts?: {
  status?: LeadStatus;
  /** Name / email / phone contains (Jim 2026-09-24: "a name search box"). */
  q?: string;
  /** Archived contacts are settled and hidden unless asked for. */
  view?: 'active' | 'archived' | 'all';
  /** Subscription is separate from the pipeline status. */
  subscribed?: boolean;
  /** Who the lead went to: a user id, or 'none' for leads nobody holds. */
  owner?: string;
  limit?: number;
}): Promise<Lead[]> {
  const limit = opts?.limit ?? 200;
  const view = opts?.view ?? 'active';
  const conds = [];
  if (view === 'active') conds.push(isNull(leads.archivedAt));
  if (view === 'archived') conds.push(isNotNull(leads.archivedAt));
  if (opts?.status) conds.push(eq(leads.status, opts.status));
  if (opts?.subscribed === true) conds.push(eq(leads.unsubscribed, false));
  if (opts?.subscribed === false) conds.push(eq(leads.unsubscribed, true));
  if (opts?.owner === 'none') conds.push(isNull(leads.ownerId));
  else if (opts?.owner) conds.push(eq(leads.ownerId, opts.owner));
  if (opts?.q) {
    const like = `%${opts.q.replace(/[%_\\]/g, '\\$&')}%`;
    // A number is printed as (940) 905-3090 and stored as 940-905-3090, so a
    // search that is only a phone number is matched on its digits.
    const digits = phoneSearchDigits(opts.q);
    conds.push(
      or(
        ilike(leads.name, like),
        ilike(leads.email, like),
        ilike(leads.phone, like),
        ...(digits ? [sql`regexp_replace(coalesce(${leads.phone}, ''), '\\D', '', 'g') like ${`%${digits}%`}`] : []),
      ),
    );
  }
  return db
    .select()
    .from(leads)
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(leads.createdAt))
    .limit(limit);
}

export async function getLeadById(id: string): Promise<Lead | undefined> {
  const [row] = await db.select().from(leads).where(eq(leads.id, id)).limit(1);
  return row;
}

export async function getLeadByUnsubscribeToken(
  token: string,
): Promise<Lead | undefined> {
  const [row] = await db
    .select()
    .from(leads)
    .where(eq(leads.unsubscribeToken, token))
    .limit(1);
  return row;
}

export async function getLeadByContactToken(
  token: string,
): Promise<Lead | undefined> {
  const [row] = await db
    .select()
    .from(leads)
    .where(eq(leads.contactToken, token))
    .limit(1);
  return row;
}

export async function updateLeadStatus(
  id: string,
  status: LeadStatus,
): Promise<Lead | undefined> {
  const now = new Date();
  // A person saying Contacted, Converted or Gave up has worked the lead: the first of those
  // is the first touch. Contacted is also "I reached out just now", which is what the old
  // "Mark contacted (now)" button recorded (the two became one control, Jim 2026-12-17).
  const humanTouch = status !== 'new';
  const [row] = await db
    .update(leads)
    .set({
      status,
      updatedAt: now,
      ...(humanTouch
        ? { firstContactedAt: sql`coalesce(${leads.firstContactedAt}, ${now})` }
        : {}),
      ...(status === 'contacted' ? { lastContactedAt: now } : {}),
    })
    .where(eq(leads.id, id))
    .returning();
  return row;
}

/**
 * Record a HUMAN contact at an explicit time (e.g. the moment a live-answered
 * call ended): sets first_contacted_at (once), last_contacted_at (never
 * earlier than what's there), and moves a `new` lead to `contacted`.
 * Converted/unsubscribed are left alone.
 */
export async function markContactedAt(id: string, at: Date): Promise<Lead | undefined> {
  const [row] = await db
    .update(leads)
    .set({
      status: sql`case when ${leads.status} = 'new' then 'contacted'::lead_status else ${leads.status} end`,
      firstContactedAt: sql`coalesce(${leads.firstContactedAt}, ${at})`,
      lastContactedAt: sql`greatest(coalesce(${leads.lastContactedAt}, ${at}), ${at})`,
      updatedAt: new Date(),
    })
    .where(eq(leads.id, id))
    .returning();
  return row;
}

/** Human contact right now (admin buttons, notes, ack link). */
export async function markContacted(id: string): Promise<Lead | undefined> {
  return markContactedAt(id, new Date());
}

/** Free-text activity note on a lead (human or automated author). */
export async function addLeadNote(input: {
  leadId: string;
  authorName: string;
  body: string;
}): Promise<void> {
  await db.insert(leadNotes).values({
    leadId: input.leadId,
    authorName: input.authorName,
    body: input.body.slice(0, 4000),
  });
}

/** Same as markContacted, addressed by the token from the notification email. */
export async function markContactedByToken(token: string): Promise<Lead | undefined> {
  const lead = await getLeadByContactToken(token);
  if (!lead) return undefined;
  return markContacted(lead.id);
}

/**
 * Set or clear the time to follow a lead up (Jim 2026-12-02). A new time starts
 * with its reminder unsent.
 */
export async function setFollowUp(id: string, at: Date | null, by: string | null): Promise<void> {
  await db
    .update(leads)
    .set({ followUpAt: at, followUpSetBy: at ? by : null, followUpRemindedAt: null, updatedAt: new Date() })
    .where(eq(leads.id, id));
}

/** Leads whose follow-up time is at or before `until` and whose reminder has not gone out. Archived = settled, skipped. */
export async function findDueFollowUps(until: Date, limit = 50): Promise<Lead[]> {
  return db
    .select()
    .from(leads)
    .where(
      and(
        isNotNull(leads.followUpAt),
        lte(leads.followUpAt, until),
        isNull(leads.followUpRemindedAt),
        isNull(leads.archivedAt),
      ),
    )
    .orderBy(leads.followUpAt)
    .limit(limit);
}

/**
 * Take one reminder to send: true for exactly one caller, and only while the
 * time it was read with still stands (a person who moved the reminder a moment
 * ago is not mailed for the old time).
 */
export async function claimFollowUpReminder(id: string, at: Date, now: Date): Promise<boolean> {
  const rows = await db
    .update(leads)
    .set({ followUpRemindedAt: now })
    .where(and(eq(leads.id, id), eq(leads.followUpAt, at), isNull(leads.followUpRemindedAt)))
    .returning({ id: leads.id });
  return rows.length > 0;
}

/** The email did not go: put the reminder back so the next sweep tries again. */
export async function releaseFollowUpReminder(id: string, claimedAt: Date): Promise<void> {
  await db
    .update(leads)
    .set({ followUpRemindedAt: null })
    .where(and(eq(leads.id, id), eq(leads.followUpRemindedAt, claimedAt)));
}

/** The newest note on a lead, for the reminder email ("where it stood"). */
export async function latestLeadNote(leadId: string): Promise<{ authorName: string; body: string; createdAt: Date } | undefined> {
  const [row] = await db
    .select({ authorName: leadNotes.authorName, body: leadNotes.body, createdAt: leadNotes.createdAt })
    .from(leadNotes)
    .where(eq(leadNotes.leadId, leadId))
    .orderBy(desc(leadNotes.createdAt))
    .limit(1);
  return row;
}

/**
 * Automated touch (drip email). Only bumps last_contacted_at — never status or
 * first_contacted_at, so the drip can't masquerade as a human response.
 */
export async function touchLastContacted(id: string): Promise<void> {
  const now = new Date();
  await db
    .update(leads)
    .set({ lastContactedAt: now, updatedAt: now })
    .where(eq(leads.id, id));
}

export async function unsubscribeLead(token: string): Promise<Lead | undefined> {
  // Subscription is its own flag (Jim 2026-09-24) — the pipeline status
  // keeps saying where the lead actually got to.
  const [row] = await db
    .update(leads)
    .set({ unsubscribed: true, updatedAt: new Date() })
    .where(eq(leads.unsubscribeToken, token))
    .returning();
  return row;
}

/** Admin toggle: they asked us to stop, or told us it is fine again. */
export async function setSubscription(id: string, subscribed: boolean): Promise<Lead | undefined> {
  const [row] = await db
    .update(leads)
    .set({ unsubscribed: !subscribed, updatedAt: new Date() })
    .where(eq(leads.id, id))
    .returning();
  return row;
}

/**
 * Archive = settled (Jim 2026-09-24): off the working list and out of the
 * drip; subscription untouched — "leave them in subscribed until they or we
 * unsubscribe them even if they get archived".
 */
export async function archiveLead(id: string): Promise<Lead | undefined> {
  const now = new Date();
  const [row] = await db
    .update(leads)
    .set({ archivedAt: now, updatedAt: now })
    .where(eq(leads.id, id))
    .returning();
  return row;
}

export async function unarchiveLead(id: string): Promise<Lead | undefined> {
  const [row] = await db
    .update(leads)
    .set({ archivedAt: null, updatedAt: new Date() })
    .where(eq(leads.id, id))
    .returning();
  return row;
}

/** Gone for good — the fake leads the AI call bot made while it was being tested (Jim 2026-09-24). */
export async function deleteLead(id: string): Promise<boolean> {
  const rows = await db.delete(leads).where(eq(leads.id, id)).returning({ id: leads.id });
  return rows.length > 0;
}

export type FollowupCandidate = { lead: Lead; step: number; sentCount: number };

/**
 * Open leads (new/contacted, not unsubscribed, younger than the max age) with
 * the follow-up step that is due right now, per the staggered schedule.
 */
/**
 * Correlated count of follow-ups already sent to the outer `leads` row.
 *
 * The outer column MUST be table-qualified: inside a raw `sql` fragment Drizzle
 * renders `${leads.id}` as a bare `"id"`, which Postgres resolves to the
 * subquery's own `email_events.id` — the count was always 0, so the drip
 * re-sent step 1 to every lead on every run (2026-08-29/30, 70 emails).
 */
export function followupSentCountSql() {
  return sql<number>`(
    select count(*)::int from ${emailEvents} e
    where e.lead_id = ${leads}.${sql.identifier(leads.id.name)}
      and e.kind = 'weekly_followup' and e.error is null
  )`;
}

export async function findFollowupCandidates(opts?: {
  schedule?: number[];
  now?: Date;
  limit?: number;
}): Promise<FollowupCandidate[]> {
  const schedule = opts?.schedule ?? parseFollowupSchedule(process.env.FOLLOWUP_DAYS);
  const now = opts?.now ?? new Date();
  const limit = opts?.limit ?? 200;
  const oldest = new Date(now.getTime() - FOLLOWUP_MAX_AGE_DAYS * 24 * 60 * 60 * 1000);

  const sentCount = followupSentCountSql();

  const rows = await db
    .select({ lead: leads, sentCount })
    .from(leads)
    .where(
      and(
        eq(leads.unsubscribed, false),
        // Archived = settled: no more follow-ups (Jim 2026-09-24).
        isNull(leads.archivedAt),
        // Phone-only leads (no email) never enter the email drip.
        isNotNull(leads.email),
        // Job applicants are not prospects — never drip them (2026-10-08).
        or(
          isNull(leads.flightInterest),
          notInArray(leads.flightInterest, NON_SALES_INTERESTS as string[]),
        ),
        inArray(leads.status, [...WEEKLY_EMAIL_STATUSES]),
        gt(leads.createdAt, oldest),
      ),
    )
    .orderBy(desc(leads.createdAt))
    .limit(limit);

  const due: FollowupCandidate[] = [];
  for (const { lead, sentCount: n } of rows) {
    const step = dueFollowupStep({ createdAt: lead.createdAt, sentCount: n, schedule, now });
    if (step) due.push({ lead, step, sentCount: n });
  }
  return due;
}

/** Most recent open lead with this display phone (XXX-XXX-XXXX) — for call dedupe. */
export async function findRecentLeadByEmail(
  email: string,
  since: Date = new Date(Date.now() - 24 * 60 * 60 * 1000),
): Promise<Lead | undefined> {
  const [row] = await db
    .select()
    .from(leads)
    .where(
      and(
        eq(leads.email, email),
        gt(leads.createdAt, since),
        eq(leads.unsubscribed, false),
        isNull(leads.archivedAt),
      ),
    )
    .orderBy(desc(leads.createdAt))
    .limit(1);
  return row;
}

export async function findRecentLeadByPhone(
  phone: string,
  since: Date = new Date(Date.now() - 24 * 60 * 60 * 1000),
): Promise<Lead | undefined> {
  const [row] = await db
    .select()
    .from(leads)
    .where(
      and(
        eq(leads.phone, phone),
        gt(leads.createdAt, since),
        eq(leads.unsubscribed, false),
        isNull(leads.archivedAt),
      ),
    )
    .orderBy(desc(leads.createdAt))
    .limit(1);
  return row;
}

export async function recordEmailEvent(input: {
  leadId: string;
  kind: 'auto_reply' | 'weekly_followup' | 'admin_notify' | 'manual';
  error?: string | null;
}): Promise<void> {
  await db.insert(emailEvents).values({
    leadId: input.leadId,
    kind: input.kind,
    error: input.error ?? null,
  });
}

export async function countLeads(): Promise<{
  total: number;
  new_: number;
  contacted: number;
  converted: number;
  gaveUp: number;
  unsubscribed: number;
  archived: number;
}> {
  // Pipeline counts are the working list (archived excluded); unsubscribed
  // is the flag across everyone (Jim 2026-09-24).
  const [row] = await db
    .select({
      total: sql<number>`count(*) filter (where archived_at is null)::int`,
      new_: sql<number>`count(*) filter (where status = 'new' and archived_at is null)::int`,
      contacted: sql<number>`count(*) filter (where status = 'contacted' and archived_at is null)::int`,
      converted: sql<number>`count(*) filter (where status = 'converted' and archived_at is null)::int`,
      gaveUp: sql<number>`count(*) filter (where status = 'gave_up' and archived_at is null)::int`,
      unsubscribed: sql<number>`count(*) filter (where unsubscribed)::int`,
      archived: sql<number>`count(*) filter (where archived_at is not null)::int`,
    })
    .from(leads);
  return row;
}

/** Response-time KPIs for the dashboard (last 30 days). */
export async function getResponseStats(): Promise<{
  waiting: number;
  waitingOverHour: number;
  responded30d: number;
  medianResponseMs: number | null;
  withinHourPct: number | null;
}> {
  const [row] = await db
    .select({
      waiting: sql<number>`count(*) filter (where status = 'new' and first_contacted_at is null and archived_at is null)::int`,
      waitingOverHour: sql<number>`count(*) filter (where status = 'new' and first_contacted_at is null and archived_at is null and created_at < now() - interval '1 hour')::int`,
      responded30d: sql<number>`count(*) filter (where first_contacted_at is not null and created_at > now() - interval '30 days')::int`,
      medianResponseMs: sql<number | null>`(
        percentile_cont(0.5) within group (order by extract(epoch from (first_contacted_at - created_at)))
        filter (where first_contacted_at is not null and created_at > now() - interval '30 days')
      ) * 1000`,
      withinHour: sql<number>`count(*) filter (where first_contacted_at is not null and created_at > now() - interval '30 days' and first_contacted_at - created_at <= interval '1 hour')::int`,
    })
    .from(leads);
  const median = row.medianResponseMs === null ? null : Number(row.medianResponseMs);
  return {
    waiting: row.waiting,
    waitingOverHour: row.waitingOverHour,
    responded30d: row.responded30d,
    medianResponseMs: median,
    withinHourPct: row.responded30d ? Math.round((row.withinHour / row.responded30d) * 100) : null,
  };
}

import type { Lead } from './db/schema';
import type { LeadOwner } from './rotation';
import { REMIND_LOOKAHEAD_MINUTES, remindWords } from './followUpReminder';

/**
 * Send the follow-up reminders whose time has come (Jim 2026-12-02). The order
 * of events, with the database and the mail behind `deps` so it is tested with
 * stand-ins: a reminder is claimed before its email is sent, so two sweeps
 * running together cannot both send it, and it is put back when the email fails,
 * so the next sweep tries again.
 */
export type FollowUpSweepDeps = {
  due(until: Date): Promise<Lead[]>;
  claim(id: string, at: Date, now: Date): Promise<boolean>;
  release(id: string, claimedAt: Date): Promise<void>;
  owner(lead: Lead): Promise<LeadOwner | null>;
  lastNote(leadId: string): Promise<{ authorName: string; body: string } | undefined>;
  send(
    lead: Lead,
    opts: { when: string; owner: LeadOwner | null; setBy: string | null; lastNote: { authorName: string; body: string } | null },
  ): Promise<void>;
};

export type FollowUpSweepResult = {
  considered: number;
  sent: number;
  failed: number;
  errors: Array<{ leadId: string; error: string }>;
};

export async function sendDueFollowUps(
  now: Date,
  deps: FollowUpSweepDeps,
  lookaheadMinutes = REMIND_LOOKAHEAD_MINUTES,
): Promise<FollowUpSweepResult> {
  const leads = await deps.due(new Date(now.getTime() + lookaheadMinutes * 60_000));
  const out: FollowUpSweepResult = { considered: leads.length, sent: 0, failed: 0, errors: [] };
  for (const lead of leads) {
    if (!lead.followUpAt) continue;
    const at = new Date(lead.followUpAt);
    if (!(await deps.claim(lead.id, at, now))) continue;
    try {
      // A lookup that fails must not lose the reminder: it goes without the extra line.
      const owner = await deps.owner(lead).catch(() => null);
      const lastNote = (await deps.lastNote(lead.id).catch(() => undefined)) ?? null;
      await deps.send(lead, { when: remindWords(at), owner, setBy: lead.followUpSetBy ?? null, lastNote });
      out.sent++;
    } catch (err) {
      out.failed++;
      out.errors.push({ leadId: lead.id, error: err instanceof Error ? err.message : String(err) });
      await deps.release(lead.id, now).catch(() => undefined);
    }
  }
  return out;
}

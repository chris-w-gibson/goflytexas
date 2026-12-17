import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../db';
import { suggestionReplies, suggestions, type Suggestion, type SuggestionReply } from '../db/schema';
import type { SuggestionKind, SuggestionView } from './rules';

export type NewSuggestion = {
  id: string;
  kind: SuggestionKind;
  body: string;
  pictureKey: string | null;
  pictureType: string | null;
  authorId: string;
  authorName: string;
};

export async function addSuggestion(s: NewSuggestion): Promise<Suggestion> {
  const [row] = await db.insert(suggestions).values(s).returning();
  return row;
}

export async function getSuggestion(id: string): Promise<Suggestion | undefined> {
  const [row] = await db.select().from(suggestions).where(eq(suggestions.id, id)).limit(1);
  return row;
}

export async function listSuggestions(view: SuggestionView, limit = 200): Promise<Suggestion[]> {
  return db
    .select()
    .from(suggestions)
    .where(view === 'open' ? eq(suggestions.status, 'open') : undefined)
    .orderBy(desc(suggestions.createdAt))
    .limit(limit);
}

/**
 * Mark it done. What was done is a reply in the conversation now (0021); `suggestions.reply`
 * is only the one line the first version wrote, kept and still shown on the old rows.
 */
export async function closeSuggestion(id: string, by: string): Promise<void> {
  await db
    .update(suggestions)
    .set({ status: 'done', closedByName: by, closedAt: new Date() })
    .where(eq(suggestions.id, id));
}

export async function reopenSuggestion(id: string): Promise<void> {
  await db
    .update(suggestions)
    .set({ status: 'open', closedByName: null, closedAt: null })
    .where(eq(suggestions.id, id));
}

// ---- The conversation on a suggestion (0021) ------------------------------------------------

export type NewReply = {
  id: string;
  suggestionId: string;
  authorId: string;
  authorName: string;
  body: string;
  pictureKey: string | null;
  pictureType: string | null;
};

export async function addReply(r: NewReply): Promise<SuggestionReply> {
  const [row] = await db.insert(suggestionReplies).values(r).returning();
  return row;
}

export async function getReply(id: string): Promise<SuggestionReply | undefined> {
  const [row] = await db.select().from(suggestionReplies).where(eq(suggestionReplies.id, id)).limit(1);
  return row;
}

/** The replies on these suggestions, oldest first, by suggestion. */
export async function repliesFor(ids: readonly string[]): Promise<Map<string, SuggestionReply[]>> {
  const by = new Map<string, SuggestionReply[]>();
  if (ids.length === 0) return by;
  const rows = await db
    .select()
    .from(suggestionReplies)
    .where(inArray(suggestionReplies.suggestionId, [...ids]))
    .orderBy(asc(suggestionReplies.createdAt));
  for (const r of rows) by.set(r.suggestionId, [...(by.get(r.suggestionId) ?? []), r]);
  return by;
}

/** The person who sent these has now looked at them: nothing on them is new any more. */
export async function markSeen(authorId: string, ids: readonly string[], now: Date = new Date()): Promise<void> {
  if (ids.length === 0) return;
  await db
    .update(suggestions)
    .set({ authorSeenAt: now })
    .where(and(eq(suggestions.authorId, authorId), inArray(suggestions.id, [...ids])));
}

/** How many replies are new to this person (the number on the Suggestions tab). Same rule as `unseenReplies`. */
export async function unseenReplyCount(userId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(suggestionReplies)
    .innerJoin(suggestions, eq(suggestions.id, suggestionReplies.suggestionId))
    .where(
      and(
        eq(suggestions.authorId, userId),
        sql`${suggestionReplies.authorId} is distinct from ${userId}`,
        sql`(${suggestions.authorSeenAt} is null or ${suggestionReplies.createdAt} > ${suggestions.authorSeenAt})`,
      ),
    );
  return row?.n ?? 0;
}

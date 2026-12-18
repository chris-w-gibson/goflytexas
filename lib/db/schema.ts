import {
  pgTable,
  pgEnum,
  uuid,
  text,
  timestamp,
  boolean,
  jsonb,
  integer,
  date,
  primaryKey,
  bigint,
  index,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import type { RingThroughState } from '../voice/ringThrough';
import type {
  AnsweredBy,
  CallExtraction,
  TranscriptTurn,
  TranscriptionStatus,
} from '../voice/types';

export const leadStatus = pgEnum('lead_status', [
  'new',
  'contacted',
  'converted',
  'unsubscribed',
  // 0024 (Jim 2026-12-17): tried and got nowhere ("I give up. I've tried. They're dead").
  'gave_up',
]);

export const leadSource = pgEnum('lead_source', ['web', 'manual', 'phone']);

export const leads = pgTable('leads', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  // Nullable since 0006: phone-only callers usually give no email. Never
  // auto-reply or drip a lead without one.
  email: text('email'),
  phone: text('phone'),
  flightInterest: text('flight_interest'),
  preferredContact: text('preferred_contact'),
  message: text('message'),

  status: leadStatus('status').notNull().default('new'),
  source: leadSource('source').notNull().default('web'),
  // First-touch channel attribution (gclid/utm_*), read from the gft_attr cookie
  attribution: jsonb('attribution'),

  unsubscribeToken: uuid('unsubscribe_token').defaultRandom().notNull(),
  // Subscription lives HERE, apart from the pipeline status (Jim 2026-09-24:
  // "if you select contacted you can no longer tell if they are subscribed").
  // The 'unsubscribed' enum value is legacy — nothing writes it since 0008.
  unsubscribed: boolean('unsubscribed').notNull().default(false),
  // Settled contacts (Jim 2026-09-24): hidden from the working list, out of
  // the drip, still subscribed until they or we unsubscribe them.
  archivedAt: timestamp('archived_at', { withTimezone: true }),
  // 0020 (Jim 2026-12-16): a person marked this as junk (someone selling something,
  // telemarketing). Marking archives it and gives the turn back to whoever it went to.
  junkAt: timestamp('junk_at', { withTimezone: true }),
  // One-click "I've reached out" link in the owner notification email (no login).
  contactToken: uuid('contact_token').defaultRandom().notNull(),

  // First HUMAN touch (mark-contacted, note, or ack link). Never set by the
  // automated drip — that's what makes response time honest.
  firstContactedAt: timestamp('first_contacted_at', { withTimezone: true }),
  lastContactedAt: timestamp('last_contacted_at', { withTimezone: true }),
  // 0011: who the lead went to (the rotation, a hand-over, or whoever typed
  // it in). Null = nobody; the shared inbox has it.
  ownerId: uuid('owner_id').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  // 0017 (Jim 2026-12-01): the caller got their answers from the assistant and
  // said they do not want a call back. Handed out on its own rotation.
  soft: boolean('soft').notNull().default(false),
  assignedAt: timestamp('assigned_at', { withTimezone: true }),
  // 0018 (Jim 2026-12-02): when to follow this lead up, who set it, and when
  // the reminder email for that time went out (null = not yet).
  followUpAt: timestamp('follow_up_at', { withTimezone: true }),
  followUpSetBy: text('follow_up_set_by'),
  followUpRemindedAt: timestamp('follow_up_reminded_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const emailEventKind = pgEnum('email_event_kind', [
  'auto_reply',
  'weekly_followup',
  'admin_notify',
  'manual',
]);

export const emailEvents = pgTable('email_events', {
  id: uuid('id').defaultRandom().primaryKey(),
  leadId: uuid('lead_id')
    .notNull()
    .references(() => leads.id, { onDelete: 'cascade' }),
  kind: emailEventKind('kind').notNull(),
  sentAt: timestamp('sent_at', { withTimezone: true }).defaultNow().notNull(),
  error: text('error'),
});

export type Lead = typeof leads.$inferSelect;
export type NewLead = typeof leads.$inferInsert;

export const userRole = pgEnum('user_role', ['admin', 'staff']);

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  name: text('name').notNull(),
  role: userRole('role').notNull().default('admin'),
  mustChangePassword: boolean('must_change_password').notNull().default(true),
  disabled: boolean('disabled').notNull().default(false),
  // 0011: the lead rotation. Orders are never renumbered, only swapped, so a
  // person who leaves keeps the place the list carries on from.
  inRotation: boolean('in_rotation').notNull().default(false),
  rotationOrder: integer('rotation_order'),
  // 0013: the person's cell, +1XXXXXXXXXX. Read when a caller asks the AI for a person (ring-through); lead texts are not built.
  phone: text('phone'),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const passwordResetTokens = pgTable('password_reset_tokens', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  consumedAt: timestamp('consumed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;

export const botDocuments = pgTable('bot_documents', {
  id: uuid('id').defaultRandom().primaryKey(),
  title: text('title').notNull(),
  filename: text('filename').notNull(),
  mimeType: text('mime_type').notNull(),
  content: text('content').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  uploadedBy: uuid('uploaded_by').references(() => users.id, {
    onDelete: 'set null',
  }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  // Jim 2026-12-16: a note typed into a box ('typed') next to an uploaded file ('upload'),
  // and either one can be opened and changed. Names are kept as text so the line under a
  // document still reads right after an account is removed.
  source: text('source').notNull().default('upload'),
  addedByName: text('added_by_name'),
  updatedAt: timestamp('updated_at', { withTimezone: true }),
  updatedByName: text('updated_by_name'),
});

export type BotDocument = typeof botDocuments.$inferSelect;
export type NewBotDocument = typeof botDocuments.$inferInsert;

// Chat transcripts (Jim 8/11): every widget conversation is kept so owners
// can see what visitors ask — unanswered questions are the roadmap for
// which documents to upload next.
export const chatSessions = pgTable('chat_sessions', {
  id: uuid('id').defaultRandom().primaryKey(),
  startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
  lastMessageAt: timestamp('last_message_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const chatMessages = pgTable('chat_messages', {
  id: uuid('id').defaultRandom().primaryKey(),
  sessionId: uuid('session_id')
    .notNull()
    .references(() => chatSessions.id, { onDelete: 'cascade' }),
  role: text('role').notNull(), // 'user' | 'assistant'
  content: text('content').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// Free-text activity trail per lead ("called 8/12, left VM").
export const leadNotes = pgTable('lead_notes', {
  id: uuid('id').defaultRandom().primaryKey(),
  leadId: uuid('lead_id')
    .notNull()
    .references(() => leads.id, { onDelete: 'cascade' }),
  authorName: text('author_name').notNull(),
  body: text('body').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export type ChatSession = typeof chatSessions.$inferSelect;
export type ChatMessage = typeof chatMessages.$inferSelect;
export type LeadNote = typeof leadNotes.$inferSelect;

// AI phone agent (missed calls). One row per platform call; the transcript
// arrives as a blob at call end, so it lives on the row rather than in a child
// table. platform_call_id is the idempotency key for webhook retries.
export const calls = pgTable('calls', {
  id: uuid('id').defaultRandom().primaryKey(),
  platform: text('platform').notNull(),
  platformCallId: text('platform_call_id').notNull().unique(),
  leadId: uuid('lead_id').references(() => leads.id, { onDelete: 'set null' }),
  fromNumber: text('from_number'),
  toNumber: text('to_number'),
  forwardedFrom: text('forwarded_from'),
  startedAt: timestamp('started_at', { withTimezone: true }),
  endedAt: timestamp('ended_at', { withTimezone: true }),
  durationSec: integer('duration_sec'),
  status: text('status').notNull().default('received'),
  endedReason: text('ended_reason'),
  recordingUrl: text('recording_url'),
  transcript: jsonb('transcript').$type<TranscriptTurn[]>(),
  summary: text('summary'),
  extracted: jsonb('extracted').$type<CallExtraction | null>(),
  rawPayload: jsonb('raw_payload'),
  // Phase 2 (0007): Twilio switchboard.
  answeredBy: text('answered_by').$type<AnsweredBy | null>(),
  answeredByName: text('answered_by_name'),
  parentCallId: text('parent_call_id'),
  recordingSid: text('recording_sid'),
  dialCallSid: text('dial_call_sid'),
  transcriptionStatus: text('transcription_status').$type<TranscriptionStatus | null>(),
  forwardedToAiAt: timestamp('forwarded_to_ai_at', { withTimezone: true }),
  // 0009: the on-call order chosen when the call came in (name + number, in
  // ring order). Null = the simultaneous ring of VOICE_RING_TARGETS.
  ringPlan: jsonb('ring_plan').$type<{ name: string; number: string }[] | null>(),
  // 0014: a caller who asked for a person inside an AI call: who was rung and
  // how it ended. Null = nobody was asked for.
  ringThrough: jsonb('ring_through').$type<RingThroughState | null>(),
  // 0015: 'out' = a callback we placed to a lead through our line (from_number
  // is our person's cell, to_number the customer, lead_id set when it is
  // placed). Null = a call that came in.
  direction: text('direction').$type<'out' | null>(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export type Call = typeof calls.$inferSelect;
export type NewCall = typeof calls.$inferInsert;

// On-call schedule (0009, Jim 2026-11-20). Weekday 0 = Sunday, in VOICE_TZ.
// Position 1 is rung first, position 2 next, then the AI assistant.
export const phoneStaff = pgTable('phone_staff', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  phone: text('phone').notNull().unique(),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const onCallRota = pgTable(
  'on_call_rota',
  {
    weekday: integer('weekday').notNull(),
    position: integer('position').notNull(),
    staffId: uuid('staff_id')
      .notNull()
      .references(() => phoneStaff.id, { onDelete: 'cascade' }),
  },
  (t) => ({ pk: primaryKey({ columns: [t.weekday, t.position] }) }),
);

export const onCallOverrides = pgTable(
  'on_call_overrides',
  {
    day: date('day').notNull(),
    position: integer('position').notNull(),
    staffId: uuid('staff_id')
      .notNull()
      .references(() => phoneStaff.id, { onDelete: 'cascade' }),
  },
  (t) => ({ pk: primaryKey({ columns: [t.day, t.position] }) }),
);

export type PhoneStaff = typeof phoneStaff.$inferSelect;

// Lead rotation (0011, Jim 2026-11-22). Days are Central calendar days,
// inclusive at both ends.
export const rotationDaysOff = pgTable('rotation_days_off', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  startDay: date('start_day').notNull(),
  endDay: date('end_day').notNull(),
  note: text('note'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// One row (id 1): who got the last lead and where they stood in the list.
export const rotationState = pgTable('rotation_state', {
  id: integer('id').primaryKey().default(1),
  lastUserId: uuid('last_user_id').references(() => users.id, { onDelete: 'set null' }),
  lastPosition: integer('last_position'),
  // 0017 (Jim 2026-12-01): a user id once per turn owed, for someone who took
  // a caller when it was not their turn. Spent when the list reaches them.
  owedSkips: jsonb('owed_skips').$type<string[]>().notNull().default([]),
  // 0019 (Jim 2026-12-15): a user id once per turn to make up, oldest first, for someone
  // whose lead went to whoever took that caller's next call. They get the next lead ahead
  // of the list.
  makeUp: jsonb('make_up').$type<string[]>().notNull().default([]),
  // 0017: where the soft-lead rotation stands. Same people, its own place in the list.
  softLastUserId: uuid('soft_last_user_id').references(() => users.id, { onDelete: 'set null' }),
  softLastPosition: integer('soft_last_position'),
  // 0020 (Jim 2026-12-16): like makeUp, for the soft-lead list: someone whose soft lead
  // turned out to be junk gets the next soft lead ahead of the list.
  softMakeUp: jsonb('soft_make_up').$type<string[]>().notNull().default([]),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// Media library (0010, Jim 2026-11-20). The file itself is in the storage
// bucket under storage_key; thumb_key is a small JPEG made in the browser.
export const mediaItems = pgTable('media_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  kind: text('kind').$type<'photo' | 'video'>().notNull(),
  storageKey: text('storage_key').notNull().unique(),
  thumbKey: text('thumb_key'),
  filename: text('filename').notNull(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
  width: integer('width'),
  height: integer('height'),
  durationSec: integer('duration_sec'),
  note: text('note'),
  // The admin's sign-off: everyone shown agreed and it may be posted publicly.
  // Off until an admin says so; anything that drafts or posts reads only this.
  clearedToPost: boolean('cleared_to_post').notNull().default(false),
  // 0016: who signed it off, and who asked for it to be posted (Jim 11/27).
  clearedAt: timestamp('cleared_at', { withTimezone: true }),
  clearedByName: text('cleared_by_name'),
  postRequestedAt: timestamp('post_requested_at', { withTimezone: true }),
  postRequestedByName: text('post_requested_by_name'),
  // 0025: a person posted it by hand and marked it here (Jim 12/17, Chris 12/18).
  postedAt: timestamp('posted_at', { withTimezone: true }),
  postedByName: text('posted_by_name'),
  postedWhere: text('posted_where'),
  uploadedBy: uuid('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
  uploadedByName: text('uploaded_by_name').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export type MediaItem = typeof mediaItems.$inferSelect;

// 0012: suggestions and bug reports from the team (Jim 11/25).
export const suggestions = pgTable('suggestions', {
  id: uuid('id').defaultRandom().primaryKey(),
  kind: text('kind').$type<'suggestion' | 'bug'>().notNull(),
  body: text('body').notNull(),
  pictureKey: text('picture_key'),
  pictureType: text('picture_type'),
  authorId: uuid('author_id').references(() => users.id, { onDelete: 'set null' }),
  authorName: text('author_name').notNull(),
  status: text('status').$type<'open' | 'done'>().notNull().default('open'),
  reply: text('reply'),
  closedByName: text('closed_by_name'),
  closedAt: timestamp('closed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  // 0021: when the person who sent it last looked at the page. A reply from someone
  // else after that is new to them.
  authorSeenAt: timestamp('author_seen_at', { withTimezone: true }),
});

export type Suggestion = typeof suggestions.$inferSelect;

// 0021: the conversation on a suggestion. One optional picture per turn.
export const suggestionReplies = pgTable(
  'suggestion_replies',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    suggestionId: uuid('suggestion_id')
      .notNull()
      .references(() => suggestions.id, { onDelete: 'cascade' }),
    authorId: uuid('author_id').references(() => users.id, { onDelete: 'set null' }),
    authorName: text('author_name').notNull(),
    body: text('body').notNull().default(''),
    pictureKey: text('picture_key'),
    pictureType: text('picture_type'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({ bySuggestion: index('suggestion_replies_suggestion_idx').on(t.suggestionId, t.createdAt) }),
);

export type SuggestionReply = typeof suggestionReplies.$inferSelect;

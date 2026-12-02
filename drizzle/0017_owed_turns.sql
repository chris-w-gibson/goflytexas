-- Turns owed in the lead rotation (Jim 2026-12-01: when a caller asks for a
-- person, the one who was up does not pick up and the next person takes the
-- call, "the original person who was up in rotation should remain the next up
-- because they got skipped and the following one up who got the call should be
-- skipped on the list").
--
-- Hand-applied like 0006-0016, idempotent, and it must land BEFORE the deploy
-- that reads the new column (every read of rotation_state names it):
--   railway run -s Postgres -e production -- psql "$DATABASE_PUBLIC_URL" -f drizzle/0017_owed_turns.sql
--
-- rotation_state.owed_skips   a user id once per turn owed; spent when the list reaches that person
--
-- Soft leads (same day: "there are soft leads where the AI answers legit
-- questions but that person does not want to get a call back… a separate
-- rotation with the same users… should not count for their normal rotation").
--
-- leads.soft                                        the caller asked not to be called back
-- rotation_state.soft_last_user_id / _position      where the soft-lead rotation stands

alter table rotation_state add column if not exists owed_skips jsonb not null default '[]'::jsonb;

alter table leads add column if not exists soft boolean not null default false;
alter table rotation_state add column if not exists soft_last_user_id uuid references users (id) on delete set null;
alter table rotation_state add column if not exists soft_last_position integer;

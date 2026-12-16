-- Turns to make up in the lead rotation (Jim 2026-12-15). A lead went to the
-- person whose turn it was, the caller rang again before they had reached them,
-- and somebody else took that call: "shouldn't the next lead go to Kristin and
-- then skip Trent? Otherwise Trent will get two in a row and Kristin
-- essentially gets skipped."
--
-- Hand-applied like 0006-0018, idempotent, and it must land BEFORE the deploy
-- that reads the new column (every read of rotation_state names it):
--   railway run -s Postgres -e production -- psql "$DATABASE_PUBLIC_URL" -f drizzle/0019_make_up_turns.sql
--
-- rotation_state.make_up   a user id once per turn to make up, oldest first; whoever is
--                          first in it and working gets the next lead ahead of the list

alter table rotation_state add column if not exists make_up jsonb not null default '[]'::jsonb;

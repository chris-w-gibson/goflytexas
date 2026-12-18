-- Media: a "posted" mark (Jim 2026-12-17, GFT-1217-07; Chris 2026-12-18: a person posts by
-- hand, the app does not post). Whoever puts a file on a social page marks it here, with
-- where, so the next person can see what has gone out and what is still waiting.
--
-- Hand-applied like 0006-0024, BEFORE the deploy that reads the columns: every read of
-- media_items names them. Idempotent.
--   railway run -s Postgres -e production -- psql "$DATABASE_PUBLIC_URL" -f drizzle/0025_media_posted.sql

alter table media_items add column if not exists posted_at timestamptz;
alter table media_items add column if not exists posted_by_name text;
alter table media_items add column if not exists posted_where text;

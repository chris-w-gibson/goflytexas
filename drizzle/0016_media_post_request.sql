-- Media: "we want to post this" and an admin sign-off (Jim 2026-11-27:
-- "an option to basically indicate, hey, this is something we want to post…
-- admin can sign off on it… let someone else post it other than admin").
--
-- cleared_to_post stays the one flag anything that drafts or posts reads; it
-- becomes the admin's sign-off. The new columns say who asked and who signed.
-- Rows ticked before this keep the tick and carry no name.
--
-- Hand-applied like 0006-0015, idempotent:
--   railway run -s Postgres -e production -- psql "$DATABASE_PUBLIC_URL" -f drizzle/0016_media_post_request.sql

alter table media_items add column if not exists post_requested_at timestamptz;
alter table media_items add column if not exists post_requested_by_name text;
alter table media_items add column if not exists cleared_at timestamptz;
alter table media_items add column if not exists cleared_by_name text;

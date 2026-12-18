-- Media: only what a person marked reads as ready (Jim 2026-12-17: "we need to clear out
-- these other ones, all the old ones").
--
-- The first version of the uploader (11/21) had a tick "OK to post publicly. Everyone shown
-- has agreed…" that wrote cleared_to_post with no date and no name. On 12/1 the same column
-- became the "Ready to post" mark, so the 54 files added on 11/23 and 11/28 with that tick
-- read as ready. A mark set since 11/29 always carries cleared_at, so a ready row with no
-- cleared_at is one of those and nothing else.
--
-- Data only, no column changes: it can run before or after the deploy. Idempotent.
--   railway run -s Postgres -e production -- psql "$DATABASE_PUBLIC_URL" -f drizzle/0023_media_ready_only_marked.sql

update media_items
   set cleared_to_post = false,
       post_requested_at = null,
       post_requested_by_name = null,
       updated_at = now()
 where cleared_to_post
   and cleared_at is null;

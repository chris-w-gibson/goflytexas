-- A conversation on each suggestion (Chris 2026-12-16: answer in the app, "like we do with
-- EnviroLink", instead of in Teams). Until now the only answer was one line written when an
-- admin marked it done: no picture, no way to answer without closing, no way to answer back,
-- and the person who sent it was not told.
--
-- suggestion_replies            one turn in the conversation, with one optional picture
-- suggestions.author_seen_at    when the person who sent it last looked at the page: a reply
--                               from someone else after that is new to them (the mark on the tab)
--
-- Hand-applied like 0006-0020, idempotent, and BEFORE the deploy that reads them:
--   railway run -s Postgres -e production -- psql "$DATABASE_PUBLIC_URL" -f drizzle/0021_suggestion_replies.sql

create table if not exists suggestion_replies (
  id uuid primary key default gen_random_uuid(),
  suggestion_id uuid not null references suggestions (id) on delete cascade,
  author_id uuid references users (id) on delete set null,
  author_name text not null,
  body text not null default '',
  picture_key text,
  picture_type text,
  created_at timestamptz not null default now()
);
create index if not exists suggestion_replies_suggestion_idx on suggestion_replies (suggestion_id, created_at);

alter table suggestions add column if not exists author_seen_at timestamptz;

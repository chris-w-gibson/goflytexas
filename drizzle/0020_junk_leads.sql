-- Junk leads (Jim's suggestion, 2026-12-16): "someone selling something or offering to
-- provide a service… indicate it is a junk lead / telemarketing. Then maybe delete or
-- arch the lead… I also dont want to it to take the turn from the lead distribution
-- for that person."
--
-- leads.junk_at: when a person marked the lead as junk. Marking archives it too.
-- rotation_state.soft_make_up: like make_up (0019), for the soft-lead list: a user id
-- once per turn to make up, oldest first. A junk soft lead gives its turn back here,
-- a junk regular lead gives it back in make_up.
--
-- Hand-applied like 0006-0019, idempotent, and BEFORE the deploy that reads the new
-- columns (every read of leads and rotation_state names them):
--   railway run -s Postgres -e production -- psql "$DATABASE_PUBLIC_URL" -f drizzle/0020_junk_leads.sql

alter table leads add column if not exists junk_at timestamptz;
alter table rotation_state add column if not exists soft_make_up jsonb not null default '[]'::jsonb;

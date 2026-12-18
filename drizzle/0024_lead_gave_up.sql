-- Leads: a "Gave up" status (Jim's call 2026-12-17, GFT-1217-04: "I did contact, I converted it
-- or one more is like, I give up. I've tried. They're dead").
--
-- Hand-applied like 0006-0023, and BEFORE the deploy that offers the new status: a lead set
-- to it on a database without the value fails. Idempotent. `alter type … add value` cannot
-- run inside a transaction block, so run the file as it is, with no -1 / --single-transaction:
--   railway run -s Postgres -e production -- psql "$DATABASE_PUBLIC_URL" -f drizzle/0024_lead_gave_up.sql

alter type lead_status add value if not exists 'gave_up';

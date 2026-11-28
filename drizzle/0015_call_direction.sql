-- Calling a lead back through the business line (Jim 2026-11-22 / 11-27,
-- GFT-1122-06 / GFT-1127-06): a call WE placed. 'out' = a callback from one of
-- our people to a lead; null = a call that came in, as every row so far.
--
-- Hand-applied like 0006-0014, idempotent:
--   railway run -s Postgres -e production -- psql "$DATABASE_PUBLIC_URL" -f drizzle/0015_call_direction.sql

alter table calls add column if not exists direction text;

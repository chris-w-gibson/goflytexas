-- Jim 2026-12-02: "a follow up tool if the customer says something like: can you
-- call me back tomorrow afternoon, next week, next month". A time to follow a
-- lead up, who set it, and when its reminder email went out.
-- Hand-applied like 0006-0017, BEFORE the deploy: every read of `leads` names
-- the new columns. Idempotent.
alter table leads add column if not exists follow_up_at timestamptz;
alter table leads add column if not exists follow_up_set_by text;
alter table leads add column if not exists follow_up_reminded_at timestamptz;
create index if not exists leads_follow_up_due_idx on leads (follow_up_at)
  where follow_up_at is not null and follow_up_reminded_at is null;

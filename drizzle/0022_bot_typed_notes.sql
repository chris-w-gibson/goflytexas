-- Bot Knowledge: a note typed into a box, and opening a document to change it (Jim 2026-12-16).
-- Idempotent: safe to run twice.
alter table bot_documents add column if not exists source text not null default 'upload';
alter table bot_documents add column if not exists added_by_name text;
alter table bot_documents add column if not exists updated_at timestamptz;
alter table bot_documents add column if not exists updated_by_name text;

-- A message can wait on a phone without a connection, or for tomorrow's AI allowance.
-- "Tomorrow" still means the day after it was written.
alter table public.messages add column written_at timestamptz not null default now();

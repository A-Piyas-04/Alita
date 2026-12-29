-- Every calendar of a connected account counts, not only the main one.
alter table public.events
  add column external_calendar text,                        -- null: the account's main calendar
  add column read_only boolean not null default false;      -- shared with the user, but not theirs to change

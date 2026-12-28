-- Some work is done bit by bit: "half an hour every morning". See docs/12-BRAIN.md.
alter table public.tasks
  add column daily_minutes smallint check (daily_minutes between 10 and 600),    -- at most this much a day
  add column part_of_day text check (part_of_day in ('morning','afternoon','evening'));

-- What ALITA may do on each device someone is signed in to. She writes down what she wants
-- (`actions`), the device takes it, does it, and says what became of it. See docs/13.
set search_path = public, extensions;

alter table public.devices drop constraint devices_platform_check;
alter table public.devices
  add constraint devices_platform_check check (platform in ('android','ios','web','desktop')),
  add column name text check (length(name) between 1 and 80),
  add column can text[] not null default '{}',             -- tools switched on there
  add column offers jsonb not null default '{}',           -- names of its apps, folders and scripts
  add column here_at timestamptz;                          -- last time its app was in front

alter table public.actions
  add column device_id uuid references public.devices (id) on delete set null;
create index actions_device_idx on public.actions (device_id) where status = 'waiting';

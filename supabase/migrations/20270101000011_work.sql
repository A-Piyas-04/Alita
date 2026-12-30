-- Work she does by herself: once, on a schedule, or when something happens. Every run is a list of
-- steps that survives a crash, a restart and an empty quota. See docs/13-PRESENT-ASSISTANT.md.
set search_path = public, extensions;

create table public.skills (                               -- the user's own, and switches for the built-in ones
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  slug text not null check (slug ~ '^[a-z0-9-]{2,60}$'),
  name text not null check (length(name) between 1 and 80),
  what text not null default '' check (length(what) <= 400),
  instructions text check (length(instructions) <= 20000), -- none: the built-in one of that name
  tools text[] not null default '{}',                      -- empty: whatever she may use anyway
  output text not null default 'message' check (output in ('message','docx','xlsx','md')),
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, slug)
);

create table public.workflows (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (length(title) between 1 and 200),
  goal text not null check (length(goal) between 1 and 8000),
  skill text,
  repeats text not null default 'once' check (repeats in ('once','schedule','event')),
  cadence jsonb,                                           -- {"every","at","days","month_day"}
  event text check (event in ('calendar','file','task_done','task_missed','hook')),
  output text not null default 'message' check (output in ('message','docx','xlsx','md')),
  notify text not null default 'always' check (notify in ('always','changes','never')),
  status text not null default 'active' check (status in ('active','paused','finished','cancelled')),
  next_run_at timestamptz,
  expires_at timestamptz,
  max_calls smallint not null default 12 check (max_calls between 3 and 30),  -- model calls in one run
  runs integer not null default 0,
  hook_hash text unique,                                   -- of the secret in the address others call
  conversation_id uuid references public.conversations(id) on delete set null,
  source_message_id uuid references public.messages(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((repeats = 'schedule') = (cadence is not null)),
  check ((repeats = 'event') = (event is not null))
);
create index workflows_idx on public.workflows (user_id, created_at desc);
create index workflows_event_idx on public.workflows (user_id, event) where status = 'active' and event is not null;

create table public.workflow_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  workflow_id uuid not null references public.workflows(id) on delete cascade,
  key text not null,                                       -- what started it, so it starts once
  because text,                                            -- the same in words
  data text,                                               -- what came with it from outside
  status text not null default 'planning'
    check (status in ('planning','running','waiting','checking','done','partly','failed','cancelled')),
  headline text, result text, note text,
  changed boolean,                                         -- something new since the last time
  file_id uuid references public.files(id) on delete set null,
  calls integer not null default 0, tokens_in integer not null default 0, tokens_out integer not null default 0,
  slices integer not null default 0,
  stalls smallint not null default 0,
  extended boolean not null default false,                 -- the plan was added to once
  lease_until timestamptz,
  resumes_at timestamptz,                                  -- when it has to wait for something, until when
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workflow_id, key)
);
create index workflow_runs_idx on public.workflow_runs (user_id, workflow_id, started_at desc);

create table public.workflow_steps (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  run_id uuid not null references public.workflow_runs(id) on delete cascade,
  n smallint not null,
  title text not null,
  kind text not null check (kind in ('think','tool')),
  tool text,
  args jsonb not null default '{}',
  instructions text not null default '',
  after smallint[] not null default '{}',
  status text not null default 'waiting'
    check (status in ('waiting','running','asking','done','failed','skipped')),
  attempts smallint not null default 0,
  not_before timestamptz,
  said text,                                               -- one line for the user
  result text,                                             -- all of it, for the steps after it
  foreign_text boolean not null default false,             -- somebody else wrote what is in it
  file_id uuid references public.files(id) on delete set null,
  approval_id uuid references public.approvals(id) on delete set null,
  started_at timestamptz, finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (run_id, n)
);

alter table public.actions add column step_id uuid references public.workflow_steps(id) on delete set null;

-- What happened, for the work that waits for it. Written by the same transaction that did it.
create table public.domain_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  workflow_id uuid references public.workflows(id) on delete cascade,  -- only for calls from outside
  title text not null default '',
  data text,
  created_at timestamptz not null default now(),
  handled_at timestamptz
);
create index domain_events_idx on public.domain_events (user_id, id) where handled_at is null;

-- Nothing is written when nobody waits for it, nor for what her own work did. One job a minute at
-- most, two minutes later, so ten changes in a row are one piece of news.
create function public.tell_event(p_user uuid, p_kind text, p_title text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if current_setting('alita.at_work', true) = '1' or not exists (
    select 1 from public.workflows w
    where w.user_id = p_user and w.status = 'active' and w.event = p_kind
  ) then return; end if;
  insert into public.domain_events (user_id, kind, title) values (p_user, p_kind, left(p_title, 200));
  insert into public.jobs (user_id, type, run_at, dedupe_key)
    values (p_user, 'events.deliver', now() + interval '2 minutes',
            'events.deliver:' || to_char(now(), 'YYYYMMDDHH24MI'))
    on conflict (user_id, dedupe_key) where dedupe_key is not null and status in ('queued','running') do nothing;
end $$;
revoke all on function public.tell_event(uuid, text, text) from public, anon, authenticated;

create function public.on_task_done() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.tell_event(new.user_id, 'task_done', new.title);
  return null;
end $$;
create trigger tasks_done_event after update of status on public.tasks for each row
  when (new.status = 'done' and old.status is distinct from 'done') execute function public.on_task_done();

create function public.on_block_missed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.tell_event(new.user_id, 'task_missed', new.title);
  return null;
end $$;
create trigger blocks_missed_event after update of status on public.time_blocks for each row
  when (new.status = 'missed' and old.status is distinct from 'missed') execute function public.on_block_missed();

create function public.on_file_added() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.tell_event(new.user_id, 'file', new.name);
  return null;
end $$;
create trigger files_added_event after insert on public.files for each row
  when (new.source = 'user') execute function public.on_file_added();

create function public.on_calendar_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
declare e public.events := coalesce(new, old);
begin
  if tg_op = 'UPDATE' and (new.title, new.starts_at, new.ends_at, new.status, new.location)
       is not distinct from (old.title, old.starts_at, old.ends_at, old.status, old.location) then
    return null;
  end if;
  if e.ends_at > now() then
    perform public.tell_event(e.user_id, 'calendar', e.title);
  end if;
  return null;
end $$;
create trigger events_changed_event after insert or update or delete on public.events
  for each row execute function public.on_calendar_changed();

-- What thinking costs, where it was spent. The daily quota stays in ai_usage.
alter table public.conversations
  add column ai_calls integer not null default 0,
  add column tokens_in bigint not null default 0,
  add column tokens_out bigint not null default 0;

do $$
declare t text;
begin
  foreach t in array array['skills','workflows','workflow_runs','workflow_steps','domain_events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('create policy "own rows" on public.%I for all to authenticated
      using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
  foreach t in array array['skills','workflows','workflow_runs','workflow_steps'] loop
    execute format('create trigger %I before update on public.%I for each row execute function public.touch_updated_at()',
                   t || '_touch', t);
  end loop;
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table
      public.skills, public.workflows, public.workflow_runs, public.workflow_steps;
  end if;
end $$;

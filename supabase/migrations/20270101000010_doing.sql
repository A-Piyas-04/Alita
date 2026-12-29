-- ALITA can use tools. What she may do is the user's to decide, tool by tool, and what she does
-- outside is written down before it happens, so it never happens twice. See docs/13.
set search_path = public, extensions;

alter table public.integrations drop constraint integrations_provider_check;
alter table public.integrations add constraint integrations_provider_check
  check (provider in ('google_calendar','ics','github','gmail'));
alter table public.oauth_states add column provider text not null default 'google_calendar';

create table public.tool_grants (                          -- only where the user chose something
  user_id uuid not null references auth.users(id) on delete cascade,
  tool text not null check (length(tool) between 3 and 200),
  level text not null check (level in ('never','ask','auto')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, tool)
);

create table public.actions (                              -- everything done outside, once
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  key text not null,                                       -- the same for every try of one action
  tool text not null,
  title text not null,
  args jsonb not null,
  status text not null default 'waiting'
    check (status in ('waiting','running','done','failed','unsure')),
  result text, url text,
  approval_id uuid references public.approvals(id) on delete set null,
  message_id uuid references public.messages(id) on delete set null,
  started_at timestamptz, finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, key)
);
create index actions_idx on public.actions (user_id, created_at desc);

-- What is done stays done: a finished or unclear action can't be started again.
create function public.guard_action() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.status in ('done','unsure') and new.status in ('waiting','running') then
    raise exception 'an action that may have happened is never repeated' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger actions_once before update of status on public.actions
  for each row execute function public.guard_action();

create table public.mcp_servers (                          -- keys inside: never exposed to clients
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  slug text not null check (slug ~ '^[a-z0-9_-]{1,40}$'),
  name text not null check (length(name) between 1 and 80),
  url text not null,
  credentials_enc bytea,
  status text not null default 'connected' check (status in ('connected','needs_reauth','failing')),
  tools jsonb not null default '[]',
  last_error text, checked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, slug)
);

do $$
declare t text;
begin
  foreach t in array array['tool_grants','actions','mcp_servers'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.touch_updated_at()',
                   t || '_touch', t);
  end loop;
  foreach t in array array['tool_grants','actions'] loop
    execute format('create policy "own rows" on public.%I for all to authenticated
      using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.actions;
  end if;
end $$;

-- ALITA gets to know a life instead of one pair of working hours. See docs/12-BRAIN.md.
set search_path = public, extensions;

-- ---------------------------------------------------------------- an ordinary week, in named stretches
create table public.rhythms (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  responsibility_id uuid references public.responsibilities(id) on delete cascade,
  title text not null check (length(title) between 1 and 120),
  days smallint[] not null check (cardinality(days) between 1 and 7 and days <@ '{1,2,3,4,5,6,7}'),
  starts time not null,
  ends time not null check (ends <> starts),                -- earlier than starts: past midnight
  -- own: only this role's work. any: whatever fits best. none: the user's own time, never filled.
  takes text not null check (takes in ('own','any','none')),
  source text not null default 'user' check (source in ('user','chat','learned')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (takes <> 'own' or responsibility_id is not null)
);
create index rhythms_idx on public.rhythms (user_id) where active;

-- Which job, study or side work something is for. An area ("Professional") can hold several.
alter table public.tasks add column responsibility_id uuid references public.responsibilities(id) on delete set null;
alter table public.projects add column responsibility_id uuid references public.responsibilities(id) on delete set null;

-- How closely ALITA stays on it: light = only what the user pinned, close = every start and every "did it work?".
alter table public.profiles
  add column follow_up text not null default 'close' check (follow_up in ('light','steady','close'));

-- Whether the user said how it went. Without it, "missed" is only what the silence suggests.
alter table public.time_blocks add column told boolean not null default false;
update public.time_blocks set told = true where status = 'done';

-- ---------------------------------------------------------------- what ALITA doesn't know yet, and asked
create table public.questions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  topic text not null,                                      -- stable, so the same thing isn't asked twice
  agent text not null default 'memory',
  question text not null check (length(question) between 3 and 400),
  why text,
  options jsonb not null default '[]',                      -- short answers to tap
  entity_type text, entity_id uuid,
  status text not null default 'open' check (status in ('open','answered','skipped')),
  answer text,
  message_id uuid references public.messages(id) on delete set null,         -- where she asked
  answer_message_id uuid references public.messages(id) on delete set null,  -- what the user said to it
  asked_at timestamptz not null default now(),
  settled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index questions_open_idx on public.questions (user_id, topic) where status = 'open';
create index questions_idx on public.questions (user_id, asked_at desc);

do $$
declare t text;
begin
  foreach t in array array['rhythms','questions'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('create policy "own rows" on public.%I for all to authenticated
      using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.touch_updated_at()',
                   t || '_touch', t);
  end loop;
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.rhythms, public.questions;
  end if;
end $$;

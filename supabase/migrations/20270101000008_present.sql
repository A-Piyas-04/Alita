-- ALITA is present: conversations have a memory of their own, answers have a spoken and a visible
-- side, and "remind me at five" is a thing of its own. See docs/13-PRESENT-ASSISTANT.md.
set search_path = public, extensions;

-- What a conversation is about, what was left open, and what "that one" points at.
alter table public.conversations add column state jsonb not null default '{}';

-- What she says aloud, when that isn't the text, and what she puts beside it. Filled in by code.
alter table public.messages
  add column speech text,
  add column panels jsonb not null default '[]';

alter table public.profiles
  add column style jsonb not null default '{}',               -- how the user likes to be answered
  add column focus_until timestamptz;                         -- only what can't wait gets through

-- ---------------------------------------------------------------- reminders the user asked for
create table public.reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (length(title) between 1 and 300),
  at timestamptz not null,                                    -- the next time it rings
  repeats text not null default 'none' check (repeats in ('none','daily','weekdays','weekly')),
  status text not null default 'active' check (status in ('active','done','cancelled')),
  task_id uuid references public.tasks(id) on delete set null,
  source_message_id uuid references public.messages(id) on delete set null,
  last_rang_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index reminders_idx on public.reminders (user_id, at) where status = 'active';

do $$
declare t text;
begin
  foreach t in array array['reminders'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('create policy "own rows" on public.%I for all to authenticated
      using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.touch_updated_at()',
                   t || '_touch', t);
  end loop;
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.reminders;
  end if;
end $$;

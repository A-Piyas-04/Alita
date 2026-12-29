-- Files are things of their own: attached to a message, kept with a project, found by what is in
-- them, and made by ALITA. They live in Postgres, behind services/files.py. See docs/13.
set search_path = public, extensions;

create table public.files (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(name) between 1 and 200),
  kind text not null check (kind in ('pdf','document','spreadsheet','text','image','audio')),
  mime text not null,
  size int not null check (size >= 0),
  sha256 text not null,
  source text not null default 'user' check (source in ('user','alita','capture')),
  state text not null default 'waiting' check (state in ('waiting','ready','unreadable')),
  note text,                                               -- what it is, or why it can't be read
  chars int not null default 0,
  private boolean not null default false,                  -- never shown to a model
  project_id uuid references public.projects(id) on delete set null,
  task_id uuid references public.tasks(id) on delete set null,
  person_id uuid references public.people(id) on delete set null,
  conversation_id uuid references public.conversations(id) on delete set null,
  expires_at timestamptz,                                  -- a look at the screen isn't kept
  deleted_at timestamptz,                                  -- can be undone for a week
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index files_idx on public.files (user_id, created_at desc) where deleted_at is null;

create table public.file_contents (                        -- apart, so listing files stays light
  file_id uuid primary key references public.files(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  data bytea not null
);

create table public.file_chunks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  file_id uuid not null references public.files(id) on delete cascade,
  n int not null,
  place text not null default '',                          -- 'page 3', 'sheet Costs'
  content text not null,
  embedding vector(768),
  words tsvector generated always as (to_tsvector('simple', content)) stored,
  unique (file_id, n)
);
create index file_chunks_words_idx on public.file_chunks using gin (words);
create index file_chunks_user_idx on public.file_chunks (user_id);

-- A private file is never shown to a model, so it can't have been embedded either.
create function public.forget_private_file() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.private and not old.private then
    update public.file_chunks set embedding = null where file_id = new.id;
  end if;
  return new;
end $$;
create trigger files_private after update on public.files
  for each row execute function public.forget_private_file();

alter table public.messages add column file_ids uuid[] not null default '{}';

do $$
declare t text;
begin
  foreach t in array array['files','file_contents','file_chunks'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('create policy "own rows" on public.%I for all to authenticated
      using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
  create trigger files_touch before update on public.files
    for each row execute function public.touch_updated_at();
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.files;
  end if;
  perform cron.schedule('alita-cleanup-files', '37 * * * *', $job$
    delete from public.files where expires_at < now() or deleted_at < now() - interval '7 days';
  $job$);
end $$;

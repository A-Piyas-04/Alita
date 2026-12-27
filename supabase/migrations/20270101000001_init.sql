-- ALITA V1 schema. Source of truth for the data model (see docs/04-DATA-MODEL.md).
-- Every user-owned table has user_id + RLS. All timestamps are timestamptz (UTC).
create schema if not exists extensions;
create extension if not exists vector with schema extensions;
set search_path = public, extensions;

-- ---------------------------------------------------------------- helpers
create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;

-- ---------------------------------------------------------------- profile
create table public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  timezone text not null default 'Asia/Dhaka',
  locale text not null default 'en',
  voice_lang text not null default 'en-US',
  work_start time not null default '09:00',
  work_end time not null default '21:00',
  sleep_start time not null default '00:00',
  sleep_end time not null default '07:30',
  weekend_days smallint[] not null default '{5,6}',        -- ISO: 1=Mon .. 7=Sun. Fri+Sat for Bangladesh
  quiet_start time not null default '22:30',
  quiet_end time not null default '08:00',
  briefing_time time not null default '08:15',
  evening_review_time time not null default '21:30',
  weekly_review_dow smallint not null default 6 check (weekly_review_dow between 1 and 7),
  weekly_review_time time not null default '18:00',
  max_daily_nudges smallint not null default 5 check (max_daily_nudges between 0 and 20),
  proactive_paused_until timestamptz,
  autonomy jsonb not null default '{"move_flexible_blocks":"auto","send_reminders":"auto","create_calendar_events":"ask"}',
  tts_enabled boolean not null default false,
  tts_voice text,
  estimate_multiplier numeric(4,2) not null default 1.00 check (estimate_multiplier between 1 and 2),
  privacy_ack_at timestamptz,
  onboarded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.life_areas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  kind text not null default 'custom' check (kind in
    ('professional','education','social','family','personal_projects','recreation','personal_growth','life_decisions','custom')),
  color text,
  is_protected boolean not null default false,             -- leisure/family time the planner must not consume
  weekly_target_minutes int check (weekly_target_minutes >= 0),
  sort_order int not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.responsibilities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  area_id uuid references public.life_areas(id) on delete set null,
  title text not null,
  role text,
  status text not null default 'active' check (status in ('active','paused','archived')),
  started_on date, ended_on date, notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.people (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  area_id uuid references public.life_areas(id) on delete set null,
  name text not null,
  aliases text[] not null default '{}',
  relation text,
  notes text,
  contact jsonb not null default '{}',
  desired_contact_days int check (desired_contact_days > 0),
  last_contact_at timestamptz,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  area_id uuid references public.life_areas(id) on delete set null,
  title text not null, why text,
  horizon text not null default 'medium' check (horizon in ('short','medium','long')),
  target_date date,
  status text not null default 'active' check (status in ('active','paused','achieved','dropped')),
  progress smallint not null default 0 check (progress between 0 and 100),
  last_reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  area_id uuid references public.life_areas(id) on delete set null,
  goal_id uuid references public.goals(id) on delete set null,
  title text not null, notes text,
  status text not null default 'active' check (status in ('active','paused','done','dropped')),
  target_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.habits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  area_id uuid references public.life_areas(id) on delete set null,
  title text not null,
  days smallint[] not null default '{1,2,3,4,5,6,7}',
  preferred_time time,
  duration_minutes int not null default 30 check (duration_minutes between 5 and 480),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.habit_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  habit_id uuid not null references public.habits(id) on delete cascade,
  done_on date not null,
  created_at timestamptz not null default now(),
  unique (habit_id, done_on)
);

-- ---------------------------------------------------------------- conversation
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text,
  summary text,                                            -- rolling summary of messages older than the context window
  summarized_until timestamptz,
  agent text,                                              -- null = ALITA, else a direct thread with one agent
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  role text not null check (role in ('user','alita')),
  content text not null,
  input_mode text not null default 'text' check (input_mode in ('text','voice','proactive')),
  cards jsonb not null default '[]',                       -- what was ACTUALLY executed/proposed, rendered by clients
  status text not null default 'complete' check (status in ('complete','queued','processing','failed')),
  client_message_id uuid,
  reply_to uuid references public.messages(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (user_id, client_message_id)
);
create index messages_conv_idx on public.messages (conversation_id, created_at desc);

-- ---------------------------------------------------------------- planner
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  area_id uuid references public.life_areas(id) on delete set null,
  project_id uuid references public.projects(id) on delete set null,
  goal_id uuid references public.goals(id) on delete set null,
  title text not null check (length(title) between 1 and 300),
  notes text,
  status text not null default 'todo' check (status in ('todo','in_progress','done','cancelled','delegated')),
  importance smallint not null default 3 check (importance between 1 and 5),
  consequence_level smallint not null default 1 check (consequence_level between 0 and 3),
  miss_consequence text,
  estimate_minutes int check (estimate_minutes between 5 and 6000),
  estimate_source text not null default 'default' check (estimate_source in ('user','ai','default')),
  actual_minutes int check (actual_minutes >= 0),
  due_at timestamptz,
  due_kind text not null default 'none' check (due_kind in ('hard','soft','none')),
  not_before timestamptz,
  delegated_to uuid references public.people(id) on delete set null,
  postponed_count int not null default 0,
  completed_at timestamptz,
  source_message_id uuid references public.messages(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((due_kind = 'none') = (due_at is null))
);
create index tasks_open_idx on public.tasks (user_id, due_at) where status in ('todo','in_progress');

create table public.task_dependencies (
  user_id uuid not null references auth.users(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  depends_on uuid not null references public.tasks(id) on delete cascade,
  primary key (task_id, depends_on),
  check (task_id <> depends_on)
);

create table public.events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  area_id uuid references public.life_areas(id) on delete set null,
  title text not null,
  notes text, location text,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  all_day boolean not null default false,
  flexibility text not null default 'fixed' check (flexibility in ('fixed','flexible')),
  status text not null default 'confirmed' check (status in ('confirmed','tentative','cancelled')),
  person_ids uuid[] not null default '{}',
  source text not null default 'alita' check (source in ('alita','google','ics')),
  external_id text,
  external_etag text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at),
  unique (user_id, source, external_id)
);
create index events_range_idx on public.events (user_id, starts_at, ends_at);

create table public.time_blocks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  task_id uuid references public.tasks(id) on delete cascade,
  habit_id uuid references public.habits(id) on delete cascade,
  title text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  kind text not null default 'work' check (kind in ('work','personal','leisure','habit')),
  status text not null default 'planned' check (status in ('planned','done','missed','moved')),
  is_locked boolean not null default false,                -- user pinned it; planner never moves it
  created_by text not null default 'planning',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index time_blocks_range_idx on public.time_blocks (user_id, starts_at) where status = 'planned';

-- A promise to another person. Separate from the task and from the working time on purpose.
create table public.commitments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  person_id uuid references public.people(id) on delete set null,
  counterparty text,
  task_id uuid references public.tasks(id) on delete set null,
  title text not null,
  direction text not null default 'i_owe' check (direction in ('i_owe','they_owe')),
  promised_due_at timestamptz,
  proposed_due_at timestamptz,                             -- what we'd like to renegotiate to; NOT agreed
  status text not null default 'open' check (status in ('open','renegotiating','fulfilled','cancelled')),
  fulfilled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index commitments_open_idx on public.commitments (user_id, promised_due_at) where status in ('open','renegotiating');

-- INVARIANT: a promised date changes only after the USER confirms the other person agreed.
-- The API sets alita.counterparty_confirmed = 'true' in that one endpoint's transaction.
create or replace function public.guard_commitment_due() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.promised_due_at is not null
     and new.promised_due_at is distinct from old.promised_due_at
     and coalesce(current_setting('alita.counterparty_confirmed', true), '') <> 'true' then
    raise exception 'promised_due_at can only change after the counterparty agreed'
      using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger commitments_guard before update on public.commitments
  for each row execute function public.guard_commitment_due();

-- ---------------------------------------------------------------- memory
create table public.memories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in
    ('fact','episode','commitment','preference','relationship','behavior','decision','goal')),
  content text not null check (length(content) between 1 and 2000),
  embedding vector(768),
  embedding_model text,
  confidence numeric(3,2) not null default 0.80 check (confidence between 0 and 1),
  importance smallint not null default 3 check (importance between 1 and 5),
  sensitivity text not null default 'normal' check (sensitivity in ('normal','private')),
  status text not null default 'active' check (status in ('active','superseded','archived')),
  superseded_by uuid references public.memories(id) on delete set null,
  person_id uuid references public.people(id) on delete set null,
  source_message_id uuid references public.messages(id) on delete set null,
  occurred_at timestamptz,
  expires_at timestamptz,
  pinned boolean not null default false,
  edited_by_user boolean not null default false,
  last_confirmed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (sensitivity = 'normal' or embedding is null)      -- private memories never leave the database
);
create index memories_user_idx on public.memories (user_id, status, kind);
create index memories_vec_idx on public.memories using hnsw (embedding vector_cosine_ops);

create or replace function public.match_memories(
  p_user_id uuid, p_query vector(768), p_limit int default 12, p_min_similarity float default 0.45)
returns table (id uuid, kind text, content text, confidence numeric, importance smallint,
               person_id uuid, created_at timestamptz, similarity float)
language sql stable security invoker set search_path = public, extensions as $$
  select m.id, m.kind, m.content, m.confidence, m.importance, m.person_id, m.created_at,
         1 - (m.embedding <=> p_query) as similarity
  from public.memories m
  where m.user_id = p_user_id and m.status = 'active' and m.sensitivity = 'normal'
    and m.embedding is not null and (m.expires_at is null or m.expires_at > now())
    and 1 - (m.embedding <=> p_query) >= p_min_similarity
  order by m.embedding <=> p_query
  limit least(p_limit, 50)
$$;

create table public.decisions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null, context text,
  options jsonb not null default '[]',                     -- [{name, pros[], cons[], risk}]
  recommendation text, choice text, reasoning text,
  status text not null default 'open' check (status in ('open','decided','dropped')),
  revisit_at timestamptz, decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- agents, approvals, audit
create table public.agent_settings (
  user_id uuid not null references auth.users(id) on delete cascade,
  agent text not null check (agent in
    ('planning','memory','monitoring','decision','communication','goal','research','personal_life','automation')),
  enabled boolean not null default true,
  extra_instructions text check (length(extra_instructions) <= 1000),
  updated_at timestamptz not null default now(),
  primary key (user_id, agent)
);
create table public.agent_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  agent text not null,
  trigger text not null check (trigger in ('chat','schedule','event','user')),
  status text not null default 'running' check (status in ('running','done','failed','skipped')),
  summary text,
  message_id uuid references public.messages(id) on delete set null,
  llm_calls smallint not null default 0,
  error text,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
create index agent_runs_idx on public.agent_runs (user_id, started_at desc);

create table public.drafts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  person_id uuid references public.people(id) on delete set null,
  commitment_id uuid references public.commitments(id) on delete set null,
  recipient text, channel text not null default 'other'
    check (channel in ('email','whatsapp','sms','other')),
  subject text, body text not null,
  status text not null default 'draft' check (status in ('draft','approved','sent','discarded')),
  sent_at timestamptz,                                     -- set only when the USER says they sent it
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.approvals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  agent text not null,
  action_type text not null,
  title text not null,
  rationale text not null,
  payload jsonb not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected','expired','executed','failed')),
  expires_at timestamptz not null default now() + interval '7 days',
  decided_at timestamptz,
  result jsonb,
  message_id uuid references public.messages(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index approvals_pending_idx on public.approvals (user_id, created_at desc) where status = 'pending';

create table public.activity_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  run_id uuid references public.agent_runs(id) on delete set null,
  actor text not null,                                     -- 'user', 'alita' or an agent slug
  action text not null,                                    -- e.g. task.create
  entity_type text, entity_id uuid,
  summary text not null,
  reason text,
  before jsonb, after jsonb,
  undoable boolean not null default false,
  undone_at timestamptz,
  created_at timestamptz not null default now()
);
create index activity_idx on public.activity_log (user_id, created_at desc);

create table public.research_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  question text not null,
  status text not null default 'queued' check (status in ('queued','running','done','failed')),
  summary text, findings jsonb not null default '[]', sources jsonb not null default '[]',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- proactive engine
create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  type text not null,
  payload jsonb not null default '{}',
  run_at timestamptz not null default now(),
  status text not null default 'queued' check (status in ('queued','running','done','dead')),
  attempts smallint not null default 0,
  max_attempts smallint not null default 5,
  locked_at timestamptz,
  dedupe_key text,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index jobs_due_idx on public.jobs (run_at) where status in ('queued','running');
create unique index jobs_dedupe_idx on public.jobs (user_id, dedupe_key)
  where dedupe_key is not null and status in ('queued','running');

-- Atomically claim due jobs; also reclaims jobs whose worker died > 5 minutes ago.
create or replace function public.claim_jobs(p_limit int default 5) returns setof public.jobs
language sql volatile security invoker set search_path = '' as $$
  update public.jobs j set status = 'running', locked_at = now(), attempts = j.attempts + 1
  where j.id in (
    select q.id from public.jobs q
    where q.attempts < q.max_attempts
      and ((q.status = 'queued' and q.run_at <= now())
        or (q.status = 'running' and q.locked_at < now() - interval '5 minutes'))
    order by q.run_at for update skip locked limit p_limit)
  returning j.*
$$;

create table public.insights (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  severity text not null default 'normal' check (severity in ('low','normal','urgent')),
  title text not null, body text not null,
  entity_type text, entity_id uuid,
  actions jsonb not null default '[]',
  dedupe_key text not null,
  status text not null default 'new' check (status in ('new','shown','acted','dismissed','snoozed')),
  snoozed_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, dedupe_key)
);
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  insight_id uuid references public.insights(id) on delete cascade,
  title text not null, body text not null,
  data jsonb not null default '{}',                        -- {route: "/planner?task=..."}
  urgent boolean not null default false,
  status text not null default 'pending' check (status in ('pending','sent','failed','suppressed')),
  suppressed_reason text,
  sent_at timestamptz, read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_idx on public.notifications (user_id, created_at desc);

create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('morning','evening','weekly')),
  period_start date not null,
  headline text not null, body text not null,
  stats jsonb not null default '{}',
  generated_by text not null check (generated_by in ('llm','template')),
  created_at timestamptz not null default now(),
  unique (user_id, kind, period_start)
);
create table public.devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  platform text not null check (platform in ('android','ios','web')),
  expo_push_token text unique,
  push_mode text not null default 'none' check (push_mode in ('remote','local','none')),
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- server-only tables
create table public.integrations (                         -- encrypted secrets: never exposed to clients
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('google_calendar','ics')),
  status text not null default 'connected' check (status in ('connected','needs_reauth','disconnected')),
  credentials_enc bytea,
  settings jsonb not null default '{}',
  sync_token text, last_synced_at timestamptz, last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, provider)
);
create table public.llm_usage (                            -- quota ledger; the free quota is per project, not per user
  day_pacific date not null,                               -- Gemini daily quotas reset at midnight Pacific
  model text not null,
  bucket text not null check (bucket in ('interactive','background')),
  requests int not null default 0,
  input_tokens bigint not null default 0,
  output_tokens bigint not null default 0,
  quota_hits int not null default 0,
  primary key (day_pacific, model, bucket)
);

-- ---------------------------------------------------------------- updated_at + RLS on everything
do $$
declare t record;
begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind = 'r' loop
    execute format('alter table public.%I enable row level security', t.relname);
    if exists (select 1 from information_schema.columns
               where table_schema='public' and table_name=t.relname and column_name='updated_at') then
      execute format('create trigger %I before update on public.%I for each row execute function public.touch_updated_at()',
                     t.relname || '_touch', t.relname);
    end if;
    if t.relname not in ('integrations','llm_usage','jobs') then
      execute format('create policy "own rows" on public.%I for all to authenticated
        using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t.relname);
      execute format('grant select, insert, update, delete on public.%I to authenticated', t.relname);
    else
      execute format('revoke all on public.%I from anon, authenticated', t.relname);
    end if;
    execute format('revoke all on public.%I from anon', t.relname);
  end loop;
end $$;
revoke execute on function public.claim_jobs(int) from public, anon, authenticated;

-- ---------------------------------------------------------------- new user bootstrap
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (user_id, display_name)
    values (new.id, coalesce(new.raw_user_meta_data->>'display_name', ''));
  insert into public.life_areas (user_id, name, kind, color, is_protected, sort_order) values
    (new.id,'Professional','professional','#6EA8FE',false,1),
    (new.id,'Education','education','#B79CFF',false,2),
    (new.id,'Social','social','#FFB86B',false,3),
    (new.id,'Family','family','#FF8FA3',true,4),
    (new.id,'Personal Projects','personal_projects','#14F4FE',false,5),
    (new.id,'Recreation','recreation','#7EE2A8',true,6),
    (new.id,'Personal Growth','personal_growth','#F2D06B',false,7),
    (new.id,'Life Decisions','life_decisions','#C9CDD3',false,8);
  insert into public.agent_settings (user_id, agent)
    select new.id, unnest(array['planning','memory','monitoring','decision','communication',
                                'goal','research','personal_life','automation']);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------- realtime (clients refetch on change)
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table
      public.messages, public.tasks, public.events, public.time_blocks, public.commitments,
      public.approvals, public.insights, public.notifications, public.agent_runs, public.memories;
  end if;
end $$;

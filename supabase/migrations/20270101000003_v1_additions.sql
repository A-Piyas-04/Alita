-- What the build needed beyond the first schema. See DECISIONS.md.
set search_path = public, extensions;

-- ---------------------------------------------------------------- settings the spec asks for but had no column
alter table public.profiles
  add column work_on_weekends boolean not null default false,
  add column theme text not null default 'dark' check (theme in ('dark','light','system')),
  add column voice_send_immediately boolean not null default false,
  add column lock_screen_detail boolean not null default true,      -- false: pushes only say "ALITA has an update"
  add column notification_prefs jsonb not null default '{}';        -- {kind: false} switches one kind off

-- ---------------------------------------------------------------- replan proposals waiting for "Apply"
create table public.plan_proposals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  scope text not null check (scope in ('today','tomorrow','week')),
  proposal jsonb not null,
  status text not null default 'open' check (status in ('open','applied','stale')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index plan_proposals_idx on public.plan_proposals (user_id, created_at desc);

-- ---------------------------------------------------------------- first result of a create, replayed on retry
create table public.idempotency_keys (
  user_id uuid not null references auth.users(id) on delete cascade,
  key text not null check (length(key) between 8 and 200),
  route text not null,
  entity_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (user_id, route, key)
);

-- ---------------------------------------------------------------- server only: live limits per model
create table public.llm_limits (
  model text primary key,
  daily_limit int,                                         -- lowered when a 429 reports a smaller quotaValue
  exhausted_until timestamptz,
  minute_start timestamptz,
  minute_count int not null default 0,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- server only: one-time OAuth state and PKCE verifier
create table public.oauth_states (
  state text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  code_verifier_enc bytea not null,
  created_at timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['plan_proposals','idempotency_keys','llm_limits','oauth_states'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
  foreach t in array array['plan_proposals','idempotency_keys'] loop
    execute format('create policy "own rows" on public.%I for all to authenticated
      using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;
create trigger plan_proposals_touch before update on public.plan_proposals
  for each row execute function public.touch_updated_at();
create trigger llm_limits_touch before update on public.llm_limits
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------- a problem that went away by itself
alter table public.insights add column resolved_at timestamptz;

-- ---------------------------------------------------------------- same claim, with a clock tests can set
drop function public.claim_jobs(int);
create function public.claim_jobs(p_limit int default 5, p_now timestamptz default now()) returns setof public.jobs
language sql volatile security invoker set search_path = '' as $$
  update public.jobs j set status = 'running', locked_at = p_now, attempts = j.attempts + 1
  where j.id in (
    select q.id from public.jobs q
    where q.attempts < q.max_attempts
      and ((q.status = 'queued' and q.run_at <= p_now)
        or (q.status = 'running' and q.locked_at < p_now - interval '5 minutes'))
    order by q.run_at for update skip locked limit p_limit)
  returning j.*
$$;
revoke execute on function public.claim_jobs(int, timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------- lookups the app makes all the time
create index time_blocks_task_idx on public.time_blocks (task_id);
create index task_dependencies_on_idx on public.task_dependencies (depends_on);
create index activity_entity_idx on public.activity_log (user_id, entity_id);
create index insights_open_idx on public.insights (user_id, created_at desc) where status in ('new','shown','snoozed');
create index messages_user_idx on public.messages (user_id, created_at desc);

-- ---------------------------------------------------------------- the rest of what clients refetch on
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table
      public.profiles, public.life_areas, public.responsibilities, public.goals, public.projects, public.people,
      public.habits, public.habit_logs, public.decisions, public.drafts, public.reviews, public.research_items,
      public.agent_settings;
  end if;
end $$;

-- ---------------------------------------------------------------- tidy up the new tables
do $$ begin
  perform cron.schedule('alita-cleanup-extras', '27 20 * * *', $job$
    delete from public.plan_proposals where created_at < now() - interval '3 days';
    delete from public.idempotency_keys where created_at < now() - interval '3 days';
    delete from public.oauth_states where created_at < now() - interval '1 hour';
    update public.approvals set status = 'expired' where status = 'pending' and expires_at < now();
  $job$);
end $$;

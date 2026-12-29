-- Behavioural checks for the schema. Run against a LOCAL database only:
--   psql "$LOCAL_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/smoke.sql
begin;
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a','a@test.dev','{"display_name":"A"}'),
 ('00000000-0000-0000-0000-00000000000b','b@test.dev','{}');

do $$ begin
  assert (select count(*) from public.life_areas where user_id = '00000000-0000-0000-0000-00000000000a') = 8, 'bootstrap areas';
  assert (select count(*) from public.agent_settings where user_id = '00000000-0000-0000-0000-00000000000a') = 9, 'bootstrap agents';
end $$;

insert into public.tasks (user_id,title) values
 ('00000000-0000-0000-0000-00000000000a','mine'),('00000000-0000-0000-0000-00000000000b','theirs');
insert into public.commitments (id,user_id,title,promised_due_at) values
 ('00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-00000000000a','client feature', now());

-- promised date is guarded
do $$ begin
  begin
    update public.commitments set promised_due_at = now() + interval '1 day' where title='client feature';
    raise exception 'guard did not fire';
  exception when check_violation then null; end;
  update public.commitments set proposed_due_at = now() + interval '1 day', status='renegotiating' where title='client feature';
  perform set_config('alita.counterparty_confirmed','true',true);
  update public.commitments set promised_due_at = proposed_due_at, status='open' where title='client feature';
  perform set_config('alita.counterparty_confirmed','',true);
end $$;

-- private memories cannot carry an embedding
do $$ begin
  begin
    insert into public.memories (user_id,kind,content,sensitivity,embedding)
      values ('00000000-0000-0000-0000-00000000000a','fact','secret','private', array_fill(0.1::real, array[768])::extensions.vector);
    raise exception 'private embedding allowed';
  exception when check_violation then null; end;
end $$;
insert into public.memories (user_id,kind,content,embedding)
  values ('00000000-0000-0000-0000-00000000000a','fact','works at X', array_fill(0.1::real, array[768])::extensions.vector);
do $$ begin
  assert (select count(*) from public.match_memories('00000000-0000-0000-0000-00000000000a',
          array_fill(0.1::real, array[768])::extensions.vector)) = 1, 'match_memories';
end $$;

-- queue: claim once, dedupe, reclaim after a crash
insert into public.jobs (user_id,type,dedupe_key) values ('00000000-0000-0000-0000-00000000000a','x','k');
do $$ begin
  begin
    insert into public.jobs (user_id,type,dedupe_key) values ('00000000-0000-0000-0000-00000000000a','x','k');
    raise exception 'dedupe failed';
  exception when unique_violation then null; end;
  assert (select count(*) from public.claim_jobs(5)) = 1, 'claim';
  assert (select count(*) from public.claim_jobs(5)) = 0, 'double claim';
  update public.jobs set locked_at = now() - interval '6 minutes';
  assert (select count(*) from public.claim_jobs(5)) = 1, 'reclaim';
end $$;

-- RLS: user A sees only A; server-only tables are closed
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}',true);
do $$ begin
  assert (select count(*) from public.tasks) = 1, 'rls select';
  begin
    insert into public.tasks (user_id,title) values ('00000000-0000-0000-0000-00000000000b','hack');
    raise exception 'rls insert allowed';
  exception when insufficient_privilege then null; end;
  begin
    perform 1 from public.integrations;
    raise exception 'integrations readable';
  exception when insufficient_privilege then null; end;
end $$;

-- migration 3: her own proposals and keys, nobody's limits or OAuth states
insert into public.plan_proposals (user_id,scope,proposal) values ('00000000-0000-0000-0000-00000000000a','today','{}');
do $$ declare t text; begin
  begin
    insert into public.plan_proposals (user_id,scope,proposal) values ('00000000-0000-0000-0000-00000000000b','today','{}');
    raise exception 'foreign proposal allowed';
  exception when insufficient_privilege then null; end;
  foreach t in array array['llm_limits','oauth_states','llm_usage','jobs'] loop
    begin
      execute format('select 1 from public.%I', t);
      raise exception '% readable', t;
    exception when insufficient_privilege then null; end;
  end loop;
end $$;
reset role;

-- a visitor who isn't signed in gets nothing at all
set local role anon;
do $$ declare t text; begin
  foreach t in array array['tasks','memories','messages','profiles','plan_proposals','idempotency_keys','reminders'] loop
    begin
      execute format('select 1 from public.%I', t);
      raise exception '% readable by anon', t;
    exception when insufficient_privilege then null; end;
  end loop;
end $$;
reset role;
rollback;
\echo 'schema smoke test: ok'

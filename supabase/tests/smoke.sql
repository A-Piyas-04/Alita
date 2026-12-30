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
delete from public.jobs; -- a database in use has work waiting; all of this is rolled back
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

-- migration 11: work starts once per occasion, news is only written for work that waits for it, and
-- what her own work changes is no news
insert into public.tasks (id,user_id,title) values
  ('00000000-0000-0000-0000-0000000000f1','00000000-0000-0000-0000-00000000000a','nobody waits'),
  ('00000000-0000-0000-0000-0000000000f2','00000000-0000-0000-0000-00000000000a','somebody waits'),
  ('00000000-0000-0000-0000-0000000000f3','00000000-0000-0000-0000-00000000000a','her own');
do $$ declare w uuid; begin
  update public.tasks set status = 'done' where id = '00000000-0000-0000-0000-0000000000f1';
  assert (select count(*) from public.domain_events) = 0, 'news without anyone waiting';
  insert into public.workflows (user_id,title,goal,repeats,event)
    values ('00000000-0000-0000-0000-00000000000a','After a task','Look what is next','event','task_done')
    returning id into w;
  update public.tasks set status = 'done' where id = '00000000-0000-0000-0000-0000000000f2';
  assert (select count(*) from public.domain_events where title = 'somebody waits') = 1, 'news lost';
  perform set_config('alita.at_work','1',true);
  update public.tasks set status = 'done' where id = '00000000-0000-0000-0000-0000000000f3';
  perform set_config('alita.at_work','',true);
  assert (select count(*) from public.domain_events) = 1, 'her own work woke her work';
  insert into public.workflow_runs (user_id,workflow_id,key) values ('00000000-0000-0000-0000-00000000000a',w,'e:1');
  begin
    insert into public.workflow_runs (user_id,workflow_id,key) values ('00000000-0000-0000-0000-00000000000a',w,'e:1');
    raise exception 'the same run twice';
  exception when unique_violation then null; end;
  begin
    insert into public.workflows (user_id,title,goal,repeats) values ('00000000-0000-0000-0000-00000000000a','x','y','schedule');
    raise exception 'a schedule without times';
  exception when check_violation then null; end;
  delete from public.tasks where id::text like '%000f_';
end $$;

-- migration 12: a computer is a device, and forgetting one leaves what was done there on record
do $$ declare d uuid; begin
  insert into public.devices (user_id,platform,name,can) values ('00000000-0000-0000-0000-00000000000a','desktop','PC','{device.open_app}') returning id into d;
  insert into public.actions (user_id,key,tool,title,args,status,device_id)
    values ('00000000-0000-0000-0000-00000000000a','dev:1','device.open_app','Open it','{}','done',d);
  delete from public.devices where id = d;
  assert (select count(*) from public.actions where key = 'dev:1' and device_id is null) = 1, 'the record went with the device';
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
  foreach t in array array['tasks','memories','messages','profiles','plan_proposals','idempotency_keys','reminders',
                         'skills','workflows','workflow_runs','workflow_steps','domain_events'] loop
    begin
      execute format('select 1 from public.%I', t);
      raise exception '% readable by anon', t;
    exception when insufficient_privilege then null; end;
  end loop;
end $$;
reset role;
rollback;
\echo 'schema smoke test: ok'

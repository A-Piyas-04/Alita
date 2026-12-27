-- Zero-cost scheduler: Postgres checks for due work every minute and wakes the API ONLY when there is some.
-- Before this does anything, store two secrets once (docs/09-DEPLOYMENT.md):
--   select vault.create_secret('https://<api>.vercel.app', 'alita_api_url');
--   select vault.create_secret('<WORKER_SECRET>',          'alita_worker_secret');
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

create or replace function public.alita_tick() returns void
language plpgsql security definer set search_path = '' as $$
declare v_url text; v_secret text;
begin
  update public.jobs set status = 'dead', last_error = coalesce(last_error, 'max attempts reached')
    where status in ('queued','running') and attempts >= max_attempts
      and (status = 'queued' or locked_at < now() - interval '5 minutes');

  if not exists (
    select 1 from public.jobs
    where attempts < max_attempts
      and ((status = 'queued' and run_at <= now())
        or (status = 'running' and locked_at < now() - interval '5 minutes'))) then
    return;                                                -- nothing due: costs nothing
  end if;

  select decrypted_secret into v_url    from vault.decrypted_secrets where name = 'alita_api_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'alita_worker_secret';
  if v_url is null or v_secret is null then return; end if;

  perform net.http_post(
    url := v_url || '/internal/worker/run',
    headers := jsonb_build_object('Content-Type','application/json','Authorization','Bearer ' || v_secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000);
end $$;
revoke execute on function public.alita_tick() from public, anon, authenticated;

select cron.schedule('alita-tick', '* * * * *', 'select public.alita_tick()');
select cron.schedule('alita-cleanup', '17 20 * * *', $$
  delete from public.jobs where status in ('done','dead') and updated_at < now() - interval '14 days';
  delete from public.agent_runs where started_at < now() - interval '90 days';
  delete from public.notifications where created_at < now() - interval '60 days';
  delete from cron.job_run_details where end_time < now() - interval '3 days';
$$);

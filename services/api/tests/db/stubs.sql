-- The parts of Supabase the migrations lean on, for a plain Postgres with pgvector.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
create schema auth;
create schema vault;
create schema net;
create schema cron;
create schema extensions;
grant usage on schema public, auth, extensions to anon, authenticated, service_role;
-- Supabase's own default: new tables are open to these roles until a migration closes them.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  raw_user_meta_data jsonb default '{}'
);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')::uuid
$$;
create view vault.decrypted_secrets as
  select name, secret as decrypted_secret from (values
    ('alita_api_url', 'https://api.example'), ('alita_worker_secret', 'secret')) v (name, secret);
create table net.calls (id serial primary key, url text, headers jsonb, body jsonb);
create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}',
  headers jsonb default '{}', timeout_milliseconds int default 5000) returns bigint
language sql as $$ insert into net.calls (url, headers, body) values (url, headers, body) returning id $$;
create table cron.jobs (name text primary key, schedule text, command text);
create table cron.job_run_details (end_time timestamptz);
create function cron.schedule(name text, schedule text, command text) returns bigint
language sql as $$ insert into cron.jobs values (name, schedule, command); select 1::bigint $$;
create publication supabase_realtime;

alter table public.hubs add column if not exists offline_alerted timestamptz;
create extension if not exists pg_cron;
create extension if not exists pg_net;
-- Nøkkelen lages i databasen og brukes bare mellom den og serveren.
insert into public.settings(key, value) values ('cron', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')) on conflict (key) do nothing;
select cron.schedule('cube-varsel', '*/5 * * * *', $$
  select net.http_post(
    url := 'https://xopwfrytqrjchvexxfon.supabase.co/functions/v1/api/cron/varsel',
    headers := jsonb_build_object('content-type', 'application/json', 'x-cron-key', (select value from public.settings where key = 'cron')),
    body := '{}'::jsonb)
$$);

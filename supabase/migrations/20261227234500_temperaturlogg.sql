create table if not exists public.integration_readings (
  home_id int not null references public.homes(id) on delete cascade, provider text not null, device text not null,
  at timestamptz not null default now(), floor real, room real, setpoint real, outdoor real);
create index if not exists integration_readings_i on public.integration_readings (home_id, provider, device, at);
alter table public.integration_readings enable row level security;
revoke all on public.integration_readings from anon, authenticated;

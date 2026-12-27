create table if not exists public.integrations (
  home_id int not null references public.homes(id) on delete cascade, provider text not null, secret text not null,
  created timestamptz not null default now(), primary key (home_id, provider));
-- Bare serverfunksjonen leser tabellen.
alter table public.integrations enable row level security;
revoke all on public.integrations from anon, authenticated;

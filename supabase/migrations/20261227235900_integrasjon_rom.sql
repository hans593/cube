create table if not exists public.integration_places (
  home_id int not null references public.homes(id) on delete cascade, provider text not null, device text not null,
  room_id int not null references public.rooms(id) on delete cascade, primary key (home_id, provider, device));
alter table public.integration_places enable row level security;
revoke all on public.integration_places from anon, authenticated;

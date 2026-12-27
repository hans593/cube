alter table public.integration_places add column if not exists name text;
alter table public.integration_places alter column room_id drop not null;
alter table public.integration_places drop constraint integration_places_room_id_fkey;
alter table public.integration_places add constraint integration_places_room_id_fkey foreign key (room_id) references public.rooms(id) on delete set null;

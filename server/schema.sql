-- Cube: eget Neon-prosjekt, adskilt fra smarthus. Trygt å kjøre flere ganger.
create table if not exists homes (
  id serial primary key, owner text not null, name text not null,
  lat real, lon real, outdoor real, outdoor_at timestamptz,
  admin_access boolean not null default true, created timestamptz not null default now());
create table if not exists rooms (
  id serial primary key, home_id int not null references homes(id) on delete cascade, name text not null);
create table if not exists hubs (
  id text primary key, secret_hash text not null, home_id int references homes(id) on delete set null,
  claim_until timestamptz, watched_until timestamptz, last_seen timestamptz,
  version text, target_version text, created timestamptz not null default now());
create table if not exists devices (
  hub_id text not null references hubs(id) on delete cascade, ieee text not null,
  protocol text not null default 'zigbee', vendor text, model text,
  auto_kind text not null default 'annet', kind text, name text,
  room_id int references rooms(id) on delete set null,
  state jsonb not null default '{}', updated timestamptz not null default now(),
  primary key (hub_id, ieee));
create table if not exists commands (
  id serial primary key, hub_id text not null references hubs(id) on delete cascade, ieee text,
  type text not null, payload jsonb not null default '{}', status text not null default 'queued',
  error text, actor text not null, created timestamptz not null default now());
create table if not exists readings (
  hub_id text not null, ieee text not null, at timestamptz not null default now(),
  temp real, setpoint real, heating boolean, outdoor real);
create index if not exists readings_i on readings (hub_id, ieee, at);
create table if not exists releases (
  version text primary key, url text not null, sha256 text not null, signature text not null,
  created timestamptz not null default now());
-- Hvem som er admin, og hash av registreringsnøkkelen for nye huber (nøkkelen selv lagres ikke).
create table if not exists admins (user_id text primary key);
create table if not exists settings (key text primary key, value text not null);
-- Klargjort for Claude: forslag lagres, og et menneske godkjenner. Ingen AI er koblet til.
create table if not exists suggestions (
  id serial primary key, hub_id text not null, ieee text not null, value real not null,
  reason text not null, source text not null default 'manuell', status text not null default 'venter',
  created timestamptz not null default now(), decided_by text);
create table if not exists audit (
  id serial primary key, at timestamptz not null default now(), actor text not null,
  action text not null, hub_id text, detail jsonb not null default '{}');
alter table devices add column if not exists plan jsonb;
alter table devices add column if not exists plan_state text;
alter table hubs add column if not exists features jsonb not null default '[]';
alter table devices add column if not exists controls jsonb not null default '[]';
alter table hubs add column if not exists console jsonb;
alter table hubs add column if not exists console_until timestamptz;
alter table hubs add column if not exists claim_ip text;
alter table hubs add column if not exists reset boolean not null default false;
alter table hubs add column if not exists offline_alerted timestamptz;
alter table homes add column if not exists scene text;
create table if not exists integrations (
  home_id int not null references homes(id) on delete cascade, provider text not null, secret text not null,
  created timestamptz not null default now(), primary key (home_id, provider));
create table if not exists integration_readings (
  home_id int not null references homes(id) on delete cascade, provider text not null, device text not null,
  at timestamptz not null default now(), floor real, room real, setpoint real, outdoor real);
create index if not exists integration_readings_i on integration_readings (home_id, provider, device, at);
create table if not exists integration_places (
  home_id int not null references homes(id) on delete cascade, provider text not null, device text not null,
  room_id int references rooms(id) on delete set null, name text, primary key (home_id, provider, device));

-- Nettadressen huben hadde da knappen ble trykket, så appen på samme nett kan finne den.
alter table public.hubs add column if not exists claim_ip text;

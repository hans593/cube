# Cube (SmartHeat)

Futurehome Smarthub II som lokal Zigbee-hub, med egen server og app. Adskilt fra smarthus.

    hub/     programmet på huben og installasjonsskriptet
    server/  API og database (Neon Functions + Postgres)
    app/     Expo-app (nettside nå, mobil senere): kunde og admin i samme app
    docs/    flashing.md

## Hva som er testet
Testet lokalt: server og hubprogram mot ekte Postgres (PGlite) og ekte MQTT-megler, med etterlignet Zigbee2MQTT
(`cd server && npm test`). Appen er klikket gjennom i demo i Chromium.

**Ikke testet:** ekte Neon, innlogging med Neon Auth, ekte hub, `install.sh`, funksjonsknappen, OTA på hub, mobil (iOS/Android).

**Bygget, men ikke testet mot ekte utstyr:** Tuya Wi-Fi, Z-Wave (`cube-zwave` på huben), forvarming, signert fjernoppdatering. Claude-gjennomgang er klargjort, men av (`ANTHROPIC_API_KEY` er ikke satt).

## Se appen
    cd app && npm install && npx expo start --web      # uten adresser: demo

## Sette i drift (krever ditt ja)
1. Nytt Neon-prosjekt «cube». Kjør `server/schema.sql`. Slå på Neon Auth.
2. Deploy `server/index.js` som Neon Function med miljøvariablene:
   `DATABASE_URL`, `NEON_AUTH_BASE_URL`, `NEON_AUTH_JWKS_URL`, `ALLOWED_ORIGINS` (adressen til appen), evt. `IDLE_SECONDS`.
   Admin: `insert into admins select id from auth.users where email='din@epost';` etter at du har laget bruker.
   Registreringsnøkkel til nye huber lages i appen under Admin.
3. Appen bygges med `EXPO_PUBLIC_API_URL` og `EXPO_PUBLIC_AUTH_URL` (adresser, ikke hemmeligheter):
   `npx expo export -p web`, og legg `dist/` på GitHub Pages eller Netlify. Legg adressen inn som trusted domain i Neon Auth.
4. Hub: følg `docs/flashing.md`, så `bash hub/install.sh`.

## Legge til en hub
Trykk på knappen på huben (eller `cube-claim` over SSH), og skriv hub-ID i appen innen 10 minutter.

## Oppdatere huber (OTA)
    node scripts/sign-release.mjs keygen     # én gang, FØR install.sh på første hub (lager hub/release.pub)
    node scripts/sign-release.mjs 0.2.0      # lager dist/cube-agent-0.2.0.tar.gz, sha256 og signatur
Legg pakken et sted med https-adresse uten innlogging, registrer versjonen (`POST /api/admin/releases`) og rull ut fra Admin.
Uten `release.pub` på huben avvises alle oppdateringer. Ruller tilbake hvis ny versjon ikke får kontakt etter 3 oppstarter.
OTA gjelder Cube-programmet, ikke Linux eller Zigbee2MQTT.

## Kostnad
Huben spør hvert 60. sekund (`IDLE_SECONDS`) og hvert 5. sekund når noen har appen oppe. Da sover ikke databasen,
så regn med at Neons gratisplan går tom i løpet av måneden.

## Aldri i git
Nøkler, `configuration.yaml` fra huben, `coordinator_backup.json`, `radio-backup/`, bildefiler og firmware.

## Kjører nå (Neon-prosjekt «cube», Frankfurt)

Adressene under er ikke hemmeligheter.

- Server: `https://xopwfrytqrjchvexxfon.supabase.co/functions/v1/api`
- Innlogging: `https://xopwfrytqrjchvexxfon.supabase.co/auth/v1`

Start appen mot disse (PowerShell, i mappen `app`):

```
$env:EXPO_PUBLIC_API_URL="https://xopwfrytqrjchvexxfon.supabase.co/functions/v1/api"
$env:EXPO_PUBLIC_AUTH_KEY="sb_publishable_25_lOnydG3oQts_t_XMeIg_oYSL1uDw"
$env:EXPO_PUBLIC_AUTH_URL="https://xopwfrytqrjchvexxfon.supabase.co/auth/v1"
npx expo start --web
```

`localhost` er tillatt i innloggingen for testing. Slå det av før kunder tar det i bruk.

## Fjernoppdatering

Én gang: `openssl genpkey -algorithm ed25519 -out cube-release.pem`. Den offentlige delen (`openssl pkey -in cube-release.pem -pubout`) legges i `hub/release.pub`.
Hele privatfila legges i GitHub-hemmeligheten `CUBE_RELEASE_KEY` og tas vare på utenfor repoet.
Deretter: Actions → «Ny hubversjon» → versjon. I appen: Admin → «Se etter ny versjon» → «Rull ut».
Oppdateringen bytter bare Cube-programmet, ikke Linux eller Zigbee2MQTT.

## Oppdatere huben for hånd

`cd /root/cube && git pull && bash hub/install.sh`

## Alle valg og MQTT

«Alt» på en enhet viser alt enheten melder til Zigbee2MQTT. Trykk på huben for status, og som admin for MQTT-meldinger og sending.
Sikkerhetskopi, nettverksinnstillinger, utvidelser og konvertere kan ikke nås herfra. Krever hubversjon 0.3.0.

## Server på Supabase

Prosjekt «cube». Funksjonen `api` bygges fra `server/supabase.js` til `supabase/functions/api/index.js` (se esbuild-linjen i commit-historikken), og databasen står i `supabase/migrations/`.

## Ferdig bilde til nye huber

I Ubuntu (WSL), fra repoet: `sudo bash image/build.sh <armbian.img> <cube-ezsp-ncp.gbl> <ut.img>`.
Huben lager egen ID, flasher Zigbee-radioen og registrerer seg ved første oppstart.
SSH går bare med nøkkelen `~/.ssh/cube_hub`, som lages ved første bygg. Ta sikkerhetskopi av den.
Bildet inneholder registreringsnøkkelen, så det skal aldri legges i git eller deles åpent.
Ny registreringsnøkkel betyr nytt bilde.

## Status og neste bilde (27.12.2026)

Nye ting prøves først på én hub med fjernoppdatering. Når de virker, bygges bildet på nytt.

| Hva | Status | I bildet |
|---|---|---|
| Ferdig bilde (egen ID, radioflashing, SSH med nøkkel) | Bygget, første flashing ikke bekreftet | ja |
| Z-Wave (hub 0.5.0) | Ikke testet på ekte utstyr | neste bygg |
| Tuya Wi-Fi-termostat | Ikke testet på ekte utstyr | ja |
| Bluetooth | Ikke laget, trenger en føler å bygge mot | nei |
| Inkbird o.l. (egne maler per modell) | Utsatt | nei |
| Hub-ID fra MAC for klistremerke | Vurderes etter demotest | nei |

Neste bilde: `cd ~/cube-repo && git pull`, så `sudo bash image/build.sh ...` som over.

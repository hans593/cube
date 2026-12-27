#!/usr/bin/env bash
# Kjøres som root PÅ HUBEN (Armbian trixie), fra repo-mappa: bash hub/install.sh
# Trygt å kjøre flere ganger. Eksisterende Zigbee-nettverk og paringer beholdes.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Kjør som root"; exit 1; }
grep -q 'cube' /etc/hostname /proc/device-tree/model 2>/dev/null || { echo "Dette ser ikke ut som en Cube-hub. Avbryter."; exit 1; }
here=$(cd "$(dirname "$0")" && pwd)
# CUBE_IMAGE=1: bygger inn i et bilde (image/build.sh). Det som hører til den enkelte huben gjøres ved første oppstart.
image=${CUBE_IMAGE:-}

echo "== Radio: slå på strøm til Zigbee-brikken"
env=/boot/armbianEnv.txt
if ! grep -q 'efr32mg12-power-on' $env; then
  if grep -q '^overlays=' $env; then sed -i 's/^overlays=.*/& efr32mg12-power-on/' $env; else echo 'overlays=efr32mg12-power-on' >> $env; fi
  reboot_needed=1
fi

# Z-Wave-brikken får bare strøm her. Den flashes aldri.
if ! grep -q 'zgm130s-power-on' $env; then
  sed -i 's/^overlays=.*/& zgm130s-power-on/' $env; reboot_needed=1
fi

echo "== Pakker"
apt-get update -q
apt-get install -y -q mosquitto curl git make g++ gcc gpiod openssl ca-certificates
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
  apt-get install -y -q nodejs
fi

echo "== Zigbee2MQTT"
z=/opt/zigbee2mqtt
if [ ! -d $z ]; then
  git clone --depth 1 https://github.com/Koenkk/zigbee2mqtt.git $z
  (cd $z && export COREPACK_ENABLE_DOWNLOAD_PROMPT=0 && corepack enable && pnpm install --frozen-lockfile && pnpm run build)
fi
port=$(ls /dev/serial/by-id/*CP2102N* 2>/dev/null | head -1 || true)
if [ -n "$image" ]; then
  :
elif [ ! -f $z/data/configuration.yaml ]; then
  if [ -z "$port" ]; then echo "Fant ikke Zigbee-porten. Start huben på nytt og kjør skriptet igjen."; exit 1; fi
  sh "$here/z2m-config.sh" "$port"
else
  # Gammel installasjon hadde åpen nettside uten passord. Lukk den til selve huben.
  (cd $z && node -e '
    const fs=require("fs"), Y=require(require.resolve("js-yaml",{paths:[process.cwd()]}));
    const f="data/configuration.yaml", c=Y.load(fs.readFileSync(f,"utf8"));
    if (c.frontend && c.frontend.enabled !== false) { c.frontend={...(typeof c.frontend==="object"?c.frontend:{}),enabled:true,host:"127.0.0.1"}; fs.writeFileSync(f,Y.dump(c)); }
  ') || echo "ADVARSEL: klarte ikke å lukke Zigbee2MQTT-siden. Sett frontend: host: 127.0.0.1 selv."
  # Siste verdier lagres i MQTT, så de er der også rett etter omstart.
  (cd $z && node -e '
    const fs=require("fs"), Y=require(require.resolve("js-yaml",{paths:[process.cwd()]}));
    const f="data/configuration.yaml", c=Y.load(fs.readFileSync(f,"utf8"));
    if (c.device_options?.retain !== true || c.advanced?.last_seen !== "ISO_8601") { c.device_options={...c.device_options,retain:true}; c.advanced={...c.advanced,last_seen:"ISO_8601"}; fs.writeFileSync(f,Y.dump(c)); }
  ') || echo "ADVARSEL: klarte ikke å slå på lagring av siste verdier."
fi

echo "== Mosquitto kun lokalt"
printf 'listener 1883 127.0.0.1\nallow_anonymous true\n' > /etc/mosquitto/conf.d/cube.conf

echo "== Cube-program"
mkdir -p /opt/cube/releases /opt/cube/state /etc/cube
v=$(cat "$here/VERSION")
rm -rf "/opt/cube/releases/$v"; mkdir -p "/opt/cube/releases/$v"
cp -r "$here/converters" "/opt/cube/releases/$v/"
cp "$here"/{agent.js,controls.js,local.js,plan.js,tuya.js,zwave.js,package.json,package-lock.json,VERSION} "/opt/cube/releases/$v/"
(cd "/opt/cube/releases/$v" && npm ci --omit=dev --no-audit --no-fund)
ln -sfn "/opt/cube/releases/$v" /opt/cube/current
install -m 755 "$here/boot.sh" /opt/cube/boot.sh
install -m 755 "$here/cube-claim" /usr/local/bin/cube-claim
install -m 755 "$here/cube-zwave" /usr/local/bin/cube-zwave
[ -f "$here/release.pub" ] && install -m 644 "$here/release.pub" /etc/cube/release.pub

if [ -z "$image" ] && [ ! -f /etc/cube/agent.json ]; then
  read -rp "Serveradresse (https://...): " server
  read -rsp "Registreringsnøkkel (vises ikke): " enroll; echo
  id="CUBE-$(openssl rand -hex 2 | tr a-f A-F)-$(openssl rand -hex 2 | tr a-f A-F)"
  umask 077
  SERVER="$server" ENROLL="$enroll" ID="$id" SECRET="$(openssl rand -hex 32)" node -e '
    const e=process.env; process.stdout.write(JSON.stringify({server:e.SERVER.replace(/\/+$/,""),enrollKey:e.ENROLL,hubId:e.ID,secret:e.SECRET},null,2))' > /etc/cube/agent.json
  umask 022
fi

cat > /etc/systemd/system/zigbee2mqtt.service <<'UNIT'
[Unit]
Description=Zigbee2MQTT
After=network.target mosquitto.service
[Service]
WorkingDirectory=/opt/zigbee2mqtt
# Restarter radiobrikken først, ellers kan den henge etter et avbrudd
ExecStartPre=-/usr/bin/gpioset -t 500ms,0 "EFR32MG12 nRESET [GPIO1_A0]=0"
ExecStartPre=/bin/sleep 2
ExecStart=/usr/bin/node index.js
Environment=NODE_ENV=production
Restart=always
RestartSec=10
[Install]
WantedBy=multi-user.target
UNIT
cp "$here/cube-agent.service" /etc/systemd/system/
[ -n "$image" ] || systemctl daemon-reload
systemctl enable mosquitto zigbee2mqtt cube-agent
if [ -n "$image" ]; then echo "Ferdig installert i bildet."; exit 0; fi
if [ -z "${reboot_needed:-}" ]; then systemctl restart mosquitto zigbee2mqtt cube-agent; fi

echo
echo "Ferdig. Hub-ID: $(node -p 'require("/etc/cube/agent.json").hubId')"
[ -z "${reboot_needed:-}" ] || echo "Start huben på nytt nå: reboot"

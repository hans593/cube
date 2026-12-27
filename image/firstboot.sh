#!/bin/sh
# Kjøres på huben ved første oppstart av et ferdig bilde. Det som skal være unikt per hub lages her.
# Feiler radioen, prøves alt på nytt ved neste oppstart. Tjenestene starter uansett.
done_file=${CUBE_DONE:-/var/lib/cube-firstboot.done}
etc=${CUBE_ETC:-/etc/cube}
radio=${CUBE_RADIO:-/opt/cube/radio}
z2m=${CUBE_Z2M:-/opt/zigbee2mqtt}
serial=${CUBE_SERIAL:-/dev/serial/by-id}
[ -f "$done_file" ] && exit 0

[ -n "${CUBE_NOSSH:-}" ] || ssh-keygen -A

if [ ! -s "$etc/agent.json" ]; then
  . "$etc/image.env"
  id="CUBE-$(openssl rand -hex 2 | tr a-f A-F)-$(openssl rand -hex 2 | tr a-f A-F)"
  ( umask 077
    printf '{\n  "server": "%s",\n  "enrollKey": "%s",\n  "hubId": "%s",\n  "secret": "%s"\n}\n' \
      "$SERVER" "$ENROLL" "$id" "$(openssl rand -hex 32)" > "$etc/agent.json.ny" ) && mv "$etc/agent.json.ny" "$etc/agent.json"
fi

port=""
for _ in $(seq 1 "${CUBE_WAIT:-60}"); do
  port=$(ls "$serial"/*CP2102N* 2>/dev/null | head -1)
  [ -n "$port" ] && break
  sleep 1
done
[ -n "$port" ] || { echo "Fant ikke Zigbee-porten. Prøver igjen ved neste oppstart."; exit 0; }
[ -f "$z2m/data/configuration.yaml" ] || CUBE_Z2M="$z2m" sh "$radio/z2m-config.sh" "$port"

tool="$radio/tools/radio/cube_radio.py"
if python3 "$tool" detect --radio efr32mg12 --json | grep -q '"protocol": "ezsp"'; then
  echo "Zigbee-radioen har allerede riktig programvare."
elif ! python3 "$tool" flash efr32mg12 "$radio/cube-ezsp-ncp.gbl" --yes; then
  echo "Flashing av Zigbee-radioen feilet. Prøver igjen ved neste oppstart."; exit 0
fi
zwave=${CUBE_ZWAVE:-/usr/local/bin/cube-zwave}
[ ! -x "$zwave" ] || CUBE_NORESTART=1 "$zwave" || echo "Z-Wave ble ikke slått på. Kjør cube-zwave senere."
mkdir -p "$(dirname "$done_file")" && touch "$done_file"
echo "Første oppstart ferdig: $(grep hubId "$etc/agent.json")"

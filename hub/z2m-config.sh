#!/bin/sh
# Første oppsett av Zigbee2MQTT. Bruk: sh z2m-config.sh /dev/serial/by-id/...
set -eu
z=${CUBE_Z2M:-/opt/zigbee2mqtt}
mkdir -p $z/data
cat > $z/data/configuration.yaml <<YAML
version: 5
homeassistant:
  enabled: false
frontend:
  enabled: true
  port: 8080
  host: 127.0.0.1
device_options:
  retain: true
mqtt:
  base_topic: zigbee2mqtt
  server: mqtt://localhost
serial:
  port: $1
  adapter: ember
  baudrate: 115200
  rtscts: true
advanced:
  network_key: GENERATE
  pan_id: GENERATE
  ext_pan_id: GENERATE
  last_seen: ISO_8601
YAML

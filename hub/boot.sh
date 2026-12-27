#!/bin/sh
# Kjøres før programmet. Ligger utenfor oppdateringene, så en ødelagt oppdatering kan rulles tilbake.
cd /opt/cube || exit 0
[ -f state/previous ] || exit 0
n=$(( $(cat state/attempts 2>/dev/null || echo 0) + 1 ))
echo "$n" > state/attempts
if [ "$n" -gt 3 ]; then
  ln -sfn "$(cat state/previous)" current
  rm -f state/previous state/attempts
  echo "Oppdateringen virket ikke, går tilbake til forrige versjon"
fi

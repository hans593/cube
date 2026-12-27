#!/usr/bin/env bash
# Lager et ferdig Cube-bilde av et Armbian-bilde. Kjøres i Ubuntu (WSL) på PC-en:
#   sudo bash image/build.sh <armbian.img> <cube-ezsp-ncp.gbl> <ut.img>
# Det ferdige bildet inneholder registreringsnøkkelen. Hold det privat.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Kjør med sudo"; exit 1; }
[ $# = 3 ] || { echo "Bruk: sudo bash image/build.sh <armbian.img> <radio.gbl> <ut.img>"; exit 1; }
src=$(realpath "$1"); gbl=$(realpath "$2"); out=$(realpath -m "$3")
[ -f "$src" ] && [ -f "$gbl" ] || { echo "Finner ikke bildet eller radiofila"; exit 1; }
[ "$src" != "$out" ] || { echo "Ut-fila må ha et annet navn enn originalen"; exit 1; }
repo=$(cd "$(dirname "$0")/.." && pwd)
server=${CUBE_SERVER:-https://xopwfrytqrjchvexxfon.supabase.co/functions/v1/api}
radio_rev=d07a4202bbf6ae630ce799ca0a6dd17b7cce39de

read -rsp "Registreringsnøkkel (vises ikke): " enroll; echo
[[ "$enroll" =~ ^[0-9a-f]{32}$ ]] || { echo "Nøkkelen skal være 32 tegn (0-9, a-f)"; exit 1; }
# SSH bare med nøkkel. Nøkkelen lages første gang og ligger hos deg, ikke i repoet.
user=${SUDO_USER:-root}
key=$(getent passwd "$user" | cut -d: -f6)/.ssh/cube_hub
if [ ! -f "$key.pub" ]; then
  echo "== Lager SSH-nøkkel for hubene. Velg gjerne et passord på nøkkelen (kan stå tomt)."
  sudo -u "$user" mkdir -p "$(dirname "$key")"
  sudo -u "$user" ssh-keygen -t ed25519 -f "$key" -C cube-hub
fi

apt-get update -q
apt-get install -y -q qemu-user-static binfmt-support cloud-guest-utils parted e2fsprogs git
update-binfmts --enable qemu-aarch64 2>/dev/null || true

mnt=$(mktemp -d); loop=""
cleanup() {
  set +e
  for m in dev/pts dev proc sys boot; do mountpoint -q "$mnt/$m" && umount -l "$mnt/$m"; done
  mountpoint -q "$mnt" && umount "$mnt"
  [ -n "$loop" ] && losetup -d "$loop"
  rmdir "$mnt"
}
trap cleanup EXIT

echo "== Kopierer og utvider bildet"
cp "$src" "$out"
truncate -s +2G "$out"
loop=$(losetup -Pf --show "$out")
root=$(ls "$loop"p* | tail -1)
n=${root##*p}
growpart "$loop" "$n"
e2fsck -fy "$root" || [ $? -le 1 ]
resize2fs "$root"
mount "$root" "$mnt"
[ -f "$mnt/etc/armbian-release" ] || { echo "Fant ikke Armbian på siste partisjon"; exit 1; }
if [ "$n" != 1 ] && [ ! -f "$mnt/boot/armbianEnv.txt" ]; then mount "${loop}p1" "$mnt/boot"; fi
mount -t proc proc "$mnt/proc"; mount -t sysfs sys "$mnt/sys"
mount --bind /dev "$mnt/dev"; mount --bind /dev/pts "$mnt/dev/pts"

# Nettoppslag under byggingen, og ingen tjenester skal starte inne i bildet
mv "$mnt/etc/resolv.conf" "$mnt/etc/resolv.conf.cube"
cp -L /etc/resolv.conf "$mnt/etc/resolv.conf"
printf '#!/bin/sh\nexit 101\n' > "$mnt/usr/sbin/policy-rc.d"; chmod +x "$mnt/usr/sbin/policy-rc.d"
[ -x "$mnt/usr/bin/qemu-aarch64-static" ] || cp /usr/bin/qemu-aarch64-static "$mnt/usr/bin/"

echo "== Legger inn Cube (tar lang tid, Zigbee2MQTT bygges)"
rm -rf "$mnt/root/cube"; mkdir -p "$mnt/root/cube" "$mnt/opt/cube/radio"
cp -r "$repo/hub" "$mnt/root/cube/"; rm -rf "$mnt/root/cube/hub/node_modules"
chroot "$mnt" /usr/bin/env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin HOME=/root LANG=C.UTF-8 CUBE_IMAGE=1 \
  bash -c 'apt-get update -q && apt-get install -y -q git python3 openssl && bash /root/cube/hub/install.sh'

echo "== Radioverktøy og første oppstart"
tmp=$(mktemp -d)
git clone -q https://github.com/stevew817/cube2v0-haos "$tmp/radio"
git -C "$tmp/radio" checkout -q $radio_rev
cp -r "$tmp/radio/tools" "$mnt/opt/cube/radio/"; rm -rf "$tmp"
install -m 644 "$gbl" "$mnt/opt/cube/radio/cube-ezsp-ncp.gbl"
install -m 755 "$repo/image/firstboot.sh" "$mnt/opt/cube/radio/firstboot.sh"
install -m 644 "$repo/hub/z2m-config.sh" "$mnt/opt/cube/radio/z2m-config.sh"
install -m 644 "$repo/image/cube-firstboot.service" "$mnt/etc/systemd/system/"
chroot "$mnt" systemctl enable cube-firstboot
( umask 077; printf 'SERVER=%s\nENROLL=%s\n' "$server" "$enroll" > "$mnt/etc/cube/image.env" )

echo "== SSH-nøkkel, språk og opprydding"
install -d -m 700 "$mnt/root/.ssh"
install -m 600 "$key.pub" "$mnt/root/.ssh/authorized_keys"
printf 'PasswordAuthentication no\nKbdInteractiveAuthentication no\nPermitRootLogin prohibit-password\n' > "$mnt/etc/ssh/sshd_config.d/00-cube.conf"
chroot "$mnt" passwd -l root
rm -f "$mnt/root/.not_logged_in_yet"
chroot "$mnt" chage -d "$(date +%F)" -E -1 root
ln -sfn /usr/share/zoneinfo/Europe/Oslo "$mnt/etc/localtime"; echo Europe/Oslo > "$mnt/etc/timezone"
echo 'LANG=C.UTF-8' > "$mnt/etc/default/locale"
chroot "$mnt" apt-get clean
rm -f "$mnt"/etc/ssh/ssh_host_* "$mnt/usr/sbin/policy-rc.d" "$mnt/etc/resolv.conf" "$mnt/root/.bash_history"
mv "$mnt/etc/resolv.conf.cube" "$mnt/etc/resolv.conf"
: > "$mnt/etc/machine-id"
[ ! -e "$mnt/etc/cube/agent.json" ] || { echo "FEIL: bildet har fått en hub-ID"; exit 1; }
sync
echo
echo "Ferdig: $out"
echo "SSH til en hub: ssh -i $key root@IP   (ta sikkerhetskopi av $key)"

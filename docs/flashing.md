# Flashe en ny hub (slik hub nr. 1 ble gjort)

Gjøres på PC-en (Windows + WSL Ubuntu 24.04) med USB-C til huben. **Stock-firmware kan ikke legges tilbake.**

## Filer du allerede har på PC-en (ta kopi til OneDrive, de skal ikke i git)
- Bildefil: `~/cube-armbian/armbian-build/output/images/Armbian-unofficial_26.2.1_Futurehome-cube-2v0-eu_trixie_current_6.18.10_minimal.img`
- Loader: `cube2v0eu-maskrom-loader-usbplug.bin`
- Zigbee-firmware: `~/cube2v0-haos/tools/radio/firmware/out/efr32mg12/ezsp-ncp/cube-ezsp-ncp.gbl`

## Bygge bildefilen på nytt (bare hvis den mangler)
```
cd ~/cube-armbian/armbian-build && ./compile.sh BOARD=futurehome-cube-2v0-eu BRANCH=current BUILD_DESKTOP=no \
  KERNEL_CONFIGURE=no RELEASE=trixie BUILD_MINIMAL=yes PESTER_TERMINAL=no KERNEL_GIT=shallow
```
Board-støtten er fra RockPaperPencil. rkbin-adressene i Makefile måtte låses til commit
`71892e8f8b2cf70dc10dbace63929381f1b985d7`.

## Flashe
Samme fremgangsmåte som hub nr. 1: usbipd til WSL, Maskrom/Loader, `rkdeveloptool`. Vi tar den steg for steg sammen.

## Første oppstart
1. Koble nettverkskabel, finn IP-adressen i ruteren, `ssh root@<ip>`.
2. Hvis den lager alle språk og henger: `pkill -f '[l]ocale-gen'; pkill localedef`, så
   `echo 'en_US.UTF-8 UTF-8' > /etc/locale.gen && locale-gen && update-locale LANG=en_US.UTF-8 LC_ALL= LANGUAGE= && timedatectl set-timezone Europe/Oslo`
3. `apt-get update && apt-get install -y git python3`
4. `echo 'overlays=efr32mg12-power-on' >> /boot/armbianEnv.txt` (sjekk at det ikke finnes en `overlays=`-linje fra før), så `reboot`.

## Zigbee-firmware (én gang per hub)
Fra PC-en: `scp cube-ezsp-ncp.gbl root@<ip>:/root/`. På huben:
```
git clone --depth 1 https://github.com/stevew817/cube2v0-haos /root/cube2v0-haos
python3 /root/cube2v0-haos/tools/radio/cube_radio.py flash efr32mg12 /root/cube-ezsp-ncp.gbl
```
Ferdig når den melder «EZSP over ASH, version 7.5.0.0». **Ikke flash Z-Wave-brikken (ZGM130S): den kan ikke repareres.**

## Installere Cube-programmet
Få repoet over til huben (`scp -r cube-hub root@<ip>:/root/`), så `cd /root/cube-hub && bash hub/install.sh`.

## Sikre SSH
På PC-en (PowerShell): `ssh-keygen -t ed25519`, så
`type $env:USERPROFILE\.ssh\id_ed25519.pub | ssh root@<ip> "mkdir -p .ssh && cat >> .ssh/authorized_keys"`.
På huben: `sh hub/secure-ssh.sh`.

## Zigbee2MQTT-siden
Den er nå bare åpen på selve huben. Fra PC-en: `ssh -L 8080:localhost:8080 root@<ip>` og åpne http://localhost:8080.

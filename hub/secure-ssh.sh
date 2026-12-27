#!/bin/sh
# Slår av passordinnlogging, men bare når en SSH-nøkkel allerede ligger inne (ellers låses du ute).
set -eu
grep -qE '^(ssh-|ecdsa-)' /root/.ssh/authorized_keys 2>/dev/null || { echo "Legg inn SSH-nøkkelen din først (se README)."; exit 1; }
printf 'PasswordAuthentication no\nKbdInteractiveAuthentication no\nPermitRootLogin prohibit-password\n' > /etc/ssh/sshd_config.d/00-cube.conf
sshd -t && systemctl reload ssh && echo "Passordinnlogging er av. Test ny innlogging FØR du lukker dette vinduet."

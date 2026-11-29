#!/bin/sh
set -e
id
[ -f /etc/owner-control/installed ]
printf '\n[owner-startup-after-reboot]\n'
cat /tmp/owner-control.boot-id /tmp/owner-control.started
sha256sum /etc/owner-control/boot.sh
printf '\n[owner-login]\n'
grep 'option username' /etc/config/rpcd
printf '\n[port-mapping-helper-stopped]\n'
if ps w | grep '[u]pnpclient'; then exit 1; fi

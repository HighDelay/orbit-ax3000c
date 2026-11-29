#!/bin/sh
set -e
printf '\n[boot-id]\n'
cat /proc/sys/kernel/random/boot_id
printf '\n[persistent-source-integrity]\n'
(cd /etc/owner-control && sha256sum -c PAYLOAD-SHA256SUMS)
printf '\n[configuration-checksums]\n'
find /etc/config -type f ! -name firewall -exec md5sum '{}' ';'
printf '\n[account-integrity]\n'
md5sum /etc/passwd /etc/shadow /etc/dropbear/authorized_keys
printf '\n[saved-owner-login]\n'
grep 'option username' /etc/config/rpcd
printf '\n[startup]\n'
ls -l /etc/rc.d
printf '\n[no-temporary-bind-mounts]\n'
if awk '$2 == "/etc/config/rpcd" || $2 == "/usr/share/oui/menu.d" || $2 == "/usr/share/rpcd/acl.d" {found=1} END {exit !found}' /proc/mounts; then
    printf 'Unexpected temporary test bind mount remains.\n'
    exit 1
fi
printf '\n[saved-flags]\n'
for key in 'easycwmp.@local[0].enable' 'easycwmp.@acs[0].periodic_enable' 'easycwmp.@acs[0].heart_enable' 'fpt_agent.global.enabled' 'bulkdata.local.bulkdata_enable' 'bulkdata.local.periodic_statistics_enable' 'dropbear.@dropbear[0].enable' 'uhttpd.remote.enable'; do
    value=$(uci -q get "$key")
    printf '%s=%s\n' "$key" "$value"
    [ "$value" = 0 ]
done
printf '\n[processes]\n'
ps w
printf '\n[cron]\n'
crontab -l
printf '\n[owner-boot-marker]\n'
cat /tmp/owner-control.boot-id /tmp/owner-control.started
printf '\n[stop-maintenance-SSH]\n'
ubus call service delete '{"name":"dropbear"}'
sync
printf '\nPersistent settings verified; maintenance SSH stopped.\n'

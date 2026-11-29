#!/bin/sh
set -eu
R=/etc/owner-control
for name in index.html style.css app.js core.js transaction.js; do
 cmp "$R/studio/web/$name" "/www/owner/$name"
 sha256sum "/www/owner/$name"
done
cmp "$R/studio/admin.lua" /www/cgi-bin/orbit-admin
cmp "$R/studio/acl.json" /usr/share/rpcd/acl.d/orbit-owner.json
test -x /www/cgi-bin/orbit-admin
for name in admin.lua admin-lib.lua expiry.lua scheduled.lua; do
 ORBIT_LUA_FILE="$R/studio/$name" /usr/bin/lua -e 'assert(loadfile(os.getenv("ORBIT_LUA_FILE")))'
done
test -f /etc/orbit-dashboard-before.tar.gz
test -f "$R/studio-rollback.sh"
test -x /etc/init.d/owner-control
test -L /etc/rc.d/S11owner-control
grep -qF /etc/init.d/owner-control /etc/rc.local
grep -qF /etc/owner-control/boot.sh /etc/init.d/owner-control
grep -qxF /etc/owner-control/ /etc/sysupgrade.conf
grep -qxF /etc/orbit-dashboard-before.tar.gz /etc/sysupgrade.conf
test "$(uci -q get dhcp.lan.ignore)" = 1
echo 'Main LAN DHCP stays disabled.'
echo 'IPv4 forwarding:'
cat /proc/sys/net/ipv4/ip_forward
echo 'Owner schedule file:'
cat "$R/studio-schedules.json"
echo 'Cron entries:'
crontab -l
echo 'Configuration confirmation detected during this maintenance helper:'
/usr/bin/lua -e 'local M=dofile("/etc/owner-control/studio/admin-lib.lua"); print(M.apply_pending())'
echo 'WPS vendor field references:'
grep -n 'wps_pbc_enable' /lib/wifi/hostapd.sh /lib/wifi/qcawifi.sh /lib/wifi/qcawificfg80211.sh || true
echo 'Transmit power units accepted by the installed iw:'
iw help 2>&1 | awk '/txpower/{print; c=2; next} c>0{print;c--}'
echo 'Storage:'
df -k /etc
echo 'Root audit passed.'

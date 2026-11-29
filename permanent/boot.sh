#!/bin/sh
set -e
OWNER_ROOT=/etc/owner-control
[ -f "$OWNER_ROOT/installed" ] || exit 0

install_file() {
    source_name=$1
    destination=$2
    file_mode=$3
    cp "$OWNER_ROOT/$source_name" "$destination.owner-new"
    chmod "$file_mode" "$destination.owner-new"
    mv -f "$destination.owner-new" "$destination"
}

mkdir -p /www/views /www/cgi-bin /usr/share/oui/menu.d /usr/share/rpcd/acl.d
install_file owner-diagnostics.js /www/views/owner-diagnostics.js 644
install_file owner-logs.js /www/views/owner-logs.js 644
install_file owner-log-reader.cgi /www/cgi-bin/owner-diagnostics 755
install_file owner-diagnostics-menu.json /usr/share/oui/menu.d/owner-diagnostics.json 644
install_file owner-diagnostics-acl.json /usr/share/rpcd/acl.d/owner-diagnostics.json 644
install_file tr069-cron-guard.sh /lib/functions/aei_getExt_crInfo 755

# The firmware rebuilds /tmp/crontabs on each boot. Remove only the TR-069
# connection-request mapping job, preserving Wi-Fi/mesh and other cron jobs.
if [ "$(uci -q get easycwmp.@local[0].enable)" != 1 ]; then
    crontab -l > /tmp/owner-control-crontab.old 2>/dev/null || true
    if grep -q '/lib/functions/aei_getExt_crInfo' /tmp/owner-control-crontab.old; then
        awk 'index($0, "/lib/functions/aei_getExt_crInfo") == 0' /tmp/owner-control-crontab.old > /tmp/owner-control-crontab.new
        crontab /tmp/owner-control-crontab.new
    fi
fi

cat /proc/sys/kernel/random/boot_id > /tmp/owner-control.boot-id
date -u > /tmp/owner-control.started
logger -t owner-control 'Owner diagnostics installed; saved management restrictions active'

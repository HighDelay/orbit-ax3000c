#!/bin/sh
# Orbit on-device setup for the FPT AP-AX3000C v1.
#
#   sh setup.sh check
#   sh setup.sh install [--keep-isp-management] [--force-untested-firmware]
#   sh setup.sh status
#   sh setup.sh uninstall [--dry-run]
#
# Run as root from the extracted payload directory (orbit-installer.py does
# this through a temporary SSH window). Every step is idempotent. Paths take
# an optional ORBIT_ROOT prefix so the script can be exercised off-device.
set -eu

ROOT=${ORBIT_ROOT:-}
HERE=$(cd "$(dirname "$0")" && pwd)
OWNER=$ROOT/etc/owner-control
TESTED_FIRMWARE='0.11.5'
ISP_SERVICES='easycwmpd fpt_agent bulkdatad tr069_stund tr069_udp tr069_udpechoclient remotegui rtty obuspa'
ISP_FLAGS='easycwmp.@local[0].enable easycwmp.@acs[0].periodic_enable easycwmp.@acs[0].heart_enable fpt_agent.global.enabled bulkdata.local.bulkdata_enable bulkdata.local.periodic_statistics_enable'
SUPPORT_LOGINS='assist wizard'
ORIGINAL_FILES='config/easycwmp config/fpt_agent config/bulkdata config/tr069_stun config/tr069_udp config/tr069_udpecho_client config/dropbear config/rpcd rc.local sysupgrade.conf hotplug.d/iface/99-upnpc4agent'
PERSIST_PATHS='/etc/owner-control/ /etc/init.d/owner-control /etc/rc.d/S11owner-control /etc/hotplug.d/iface/99-upnpc4agent /etc/orbit-dashboard-before.tar.gz'
GUARD_MARK='# Owner control: no ISP connection-request mapping while TR-069 is disabled.'

MODE=${1:-check}; [ $# -gt 0 ] && shift
KEEP_ISP=0; FORCE=0; DRY=0
for arg in "$@"; do
    case "$arg" in
        --keep-isp-management) KEEP_ISP=1;;
        --force-untested-firmware) FORCE=1;;
        --dry-run) DRY=1;;
        *) echo "Unknown option: $arg" >&2; exit 2;;
    esac
done

say() { printf '%s\n' "$*"; }
step() { printf '\n[%s]\n' "$*"; }
die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }
# Run a command, or only print it during a dry run.
act() { if [ "$DRY" = 1 ]; then say "would run: $*"; else "$@"; fi; }
initd() { "$ROOT/etc/init.d/$1" "$2" >/dev/null 2>&1; }

board_value() {
    ubus call system board 2>/dev/null | jsonfilter -e "$1" 2>/dev/null || true
}

preflight() {
    step preflight
    [ "$(id -u 2>/dev/null || echo 0)" = 0 ] || die 'run as root'
    model=$(board_value '@.model_name')
    firmware=$(board_value '@.release.revision')
    say "model: ${model:-unknown}"
    say "firmware: ${firmware:-unknown}"
    [ "$model" = AP-AX3000C ] || die "unsupported model '${model:-unknown}' (only AP-AX3000C v1 is supported)"
    if [ "$firmware" != "$TESTED_FIRMWARE" ]; then
        [ "$FORCE" = 1 ] || die "firmware $firmware is untested (tested: $TESTED_FIRMWARE); rerun with --force-untested-firmware to accept the risk"
        say "WARNING: firmware $firmware is untested"
    fi
    # Orbit addresses these vendor sections directly.
    [ "$(uci -q get wireless.cfg053579.device)" = wifi0 ] || die 'unexpected Wi-Fi layout: 2.4 GHz primary network section not found'
    [ "$(uci -q get wireless.cfg063579.device)" = wifi1 ] || die 'unexpected Wi-Fi layout: 5 GHz primary network section not found'
    uci -q get wireless.cfg0c3579 >/dev/null || die 'unexpected Wi-Fi layout: mesh backhaul section not found'
    uci -q get repacd.MAPConfig >/dev/null || die 'vendor mesh configuration (repacd.MAPConfig) not found'
    [ -n "$(uci -q show rpcd | grep "\.username='admin'$")" ] || die 'the local admin login was not found in rpcd'
    free=$(df -k "$ROOT/etc" 2>/dev/null | awk 'NR==2 {print $4}')
    [ -n "$free" ] && [ "$free" -ge 1024 ] || die "not enough space in /etc (${free:-?} KB free, 1024 KB needed)"
    [ ! -f "$ROOT/tmp/orbit-maintenance.json" ] || die 'an Orbit SSH maintenance window is active'
    role=$(uci -q get repacd.repacd.Role || true)
    say "mesh role: ${role:-unknown}"
    [ "$role" = CAP ] || say 'NOTE: this unit is not the mesh controller (CAP); a controller can overwrite its Wi-Fi settings'
    if [ -f "$OWNER/installed" ]; then say 'existing owner-control installation: yes (upgrade)'; else say 'existing owner-control installation: no (fresh install)'; fi
    say 'preflight passed'
}

save_originals() {
    step 'save originals'
    if [ -f "$OWNER/original-files.tar.gz" ]; then
        say 'keeping the originals saved by the existing installation'
        return
    fi
    list=''
    for f in $ORIGINAL_FILES; do [ -e "$ROOT/etc/$f" ] && list="$list $f"; done
    # rc.d holds the startup links, so uninstall can restore each service's state.
    # shellcheck disable=SC2086
    tar czf "$OWNER/original-files.tar.gz.new" -C "$ROOT/etc" $list rc.d
    mv -f "$OWNER/original-files.tar.gz.new" "$OWNER/original-files.tar.gz"
    printf 'generic-1\n' > "$OWNER/originals-format"
    say "saved:$list rc.d"
}

install_file() { # source destination mode
    cp "$1" "$2.orbit-new"; chmod "$3" "$2.orbit-new"; mv -f "$2.orbit-new" "$2"
}

install_base() {
    step 'owner-control base'
    for f in boot.sh owner-diagnostics.js owner-logs.js owner-log-reader.cgi owner-diagnostics-menu.json owner-diagnostics-acl.json tr069-cron-guard.sh owner-control.init; do
        [ -f "$HERE/payload/$f" ] || die "payload is missing $f"
        install_file "$HERE/payload/$f" "$OWNER/$f" 600
    done
    chmod 700 "$OWNER/boot.sh"
    install_file "$HERE/payload/owner-control.init" "$ROOT/etc/init.d/owner-control" 755
    initd owner-control enable || ln -sf ../init.d/owner-control "$ROOT/etc/rc.d/S11owner-control"
    # Late-boot fallback: the vendor mounts the persistent overlay after early init.
    if ! grep -q '^# BEGIN owner-control$' "$ROOT/etc/rc.local" 2>/dev/null; then
        tmp="$ROOT/etc/rc.local.orbit-new"
        awk '/^exit 0$/ && !done {print "# BEGIN owner-control"; print "/etc/init.d/owner-control start || logger -t owner-control '\''Owner control startup failed'\''"; print "# END owner-control"; print ""; done=1} {print} END {if (!done) {print "# BEGIN owner-control"; print "/etc/init.d/owner-control start || logger -t owner-control '\''Owner control startup failed'\''"; print "# END owner-control"}}' "$ROOT/etc/rc.local" > "$tmp"
        chmod 644 "$tmp"; mv -f "$tmp" "$ROOT/etc/rc.local"
        say 'rc.local hook added'
    fi
    for p in $PERSIST_PATHS; do
        grep -qxF "$p" "$ROOT/etc/sysupgrade.conf" 2>/dev/null || printf '%s\n' "$p" >> "$ROOT/etc/sysupgrade.conf"
    done
    # The provisioning-only UPnP helper maps the TR-069 port; skip it while TR-069 is off.
    hook="$ROOT/etc/hotplug.d/iface/99-upnpc4agent"
    if [ -f "$hook" ] && ! grep -qF "$GUARD_MARK" "$hook"; then
        awk -v mark="$GUARD_MARK" 'NR==1 {print; print mark; print "[ \"$(uci -q get easycwmp.@local[0].enable)\" = 1 ] || exit 0"; next} {print}' "$hook" > "$hook.orbit-new"
        chmod 755 "$hook.orbit-new"; mv -f "$hook.orbit-new" "$hook"
        say 'UPnP helper guarded'
    fi
    date -u > "$OWNER/installed"
}

install_orbit() {
    step 'Orbit dashboard'
    if [ ! -f "$ROOT/etc/orbit-dashboard-before.tar.gz" ]; then
        # Lets studio-rollback.sh return to the base without Orbit.
        tar czf "$ROOT/tmp/orbit-dashboard-before.tar.gz" -C "$ROOT/" etc/owner-control etc/sysupgrade.conf
        mv "$ROOT/tmp/orbit-dashboard-before.tar.gz" "$ROOT/etc/orbit-dashboard-before.tar.gz"
    fi
    mkdir -p "$OWNER/studio"
    rm -f "$OWNER/studio/tailscale.sh" "$OWNER/studio/adblock.sh"
    cp -R "$HERE/payload/studio/." "$OWNER/studio/"
    install_file "$HERE/payload/studio-rollback.sh" "$OWNER/studio-rollback.sh" 700
    chmod 700 "$OWNER/studio/ssh-expire.sh"
}

lockdown() {
    step 'ISP remote management'
    if [ "$KEEP_ISP" = 1 ]; then say 'left unchanged (--keep-isp-management)'; return; fi
    for key in $ISP_FLAGS; do
        if uci -q get "$key" >/dev/null; then uci -q set "$key=0"; else say "not present: $key"; fi
    done
    for c in easycwmp fpt_agent bulkdata; do uci -q commit "$c" || true; done
    for s in $ISP_SERVICES; do
        [ -x "$ROOT/etc/init.d/$s" ] || continue
        initd "$s" stop || true
        initd "$s" disable || true
        say "disabled: $s"
    done
    for name in $SUPPORT_LOGINS; do
        for section in $(uci -q show rpcd | grep "\.username='$name'$" | cut -d. -f2); do
            uci -q delete "rpcd.$section"; say "removed provider login: $name"
        done
    done
    uci -q commit rpcd || true
    # Dropbear belongs to the SSH window's rollback set, so it is disabled only
    # after that window has fully closed.
    cat > "$ROOT/tmp/orbit-finish.sh" <<'FINISH'
#!/bin/sh
i=0
while [ $i -lt 150 ]; do
    [ -z "$(ls -A /var/run/rpcd/snapshot-files 2>/dev/null)" ] && [ ! -f /tmp/orbit-maintenance.json ] && break
    i=$((i+1)); sleep 2
done
sleep 10
uci -q set dropbear.@dropbear[0].enable=0 && uci -q commit dropbear
/etc/init.d/dropbear disable >/dev/null 2>&1
/etc/init.d/dropbear stop >/dev/null 2>&1
logger -t owner-control 'SSH disabled after installation window'
rm -f /tmp/orbit-finish.sh
FINISH
    chmod 700 "$ROOT/tmp/orbit-finish.sh"
    if [ -z "${ORBIT_ROOT:-}" ]; then
        ( /bin/sh /tmp/orbit-finish.sh ) </dev/null >/dev/null 2>&1 &
    fi
    say 'SSH will be disabled once the installation window closes'
}

activate() {
    step activate
    if [ -n "${ORBIT_ROOT:-}" ]; then say 'skipped in test mode'; return; fi
    sh "$OWNER/boot.sh"
    for f in index.html style.css app.js core.js transaction.js icons.js; do cmp "$OWNER/studio/web/$f" "/www/owner/$f"; done
    cmp "$OWNER/studio/admin.lua" /www/cgi-bin/orbit-admin
    cmp "$OWNER/owner-log-reader.cgi" /www/cgi-bin/owner-diagnostics
    say 'web files installed and verified'
}

status() {
    step status
    say "owner-control installed: $([ -f "$OWNER/installed" ] && echo yes || echo no)"
    say "originals saved: $([ -f "$OWNER/original-files.tar.gz" ] && echo "yes ($(cat "$OWNER/originals-format" 2>/dev/null || echo legacy))" || echo no)"
    say "Orbit files: $([ -f "$OWNER/studio/web/app.js" ] && echo present || echo absent)"
    for s in $ISP_SERVICES dropbear; do
        [ -x "$ROOT/etc/init.d/$s" ] || continue
        if initd "$s" enabled; then say "autostart on:  $s"; else say "autostart off: $s"; fi
    done
    for key in $ISP_FLAGS; do say "$key=$(uci -q get "$key" || echo '-')"; done
}

remove_line_block() { # file begin end
    [ -f "$1" ] || return 0
    if [ "$DRY" = 1 ]; then grep -q "^$2$" "$1" && say "would remove the owner-control block from ${1#"$ROOT"}"; return 0; fi
    awk -v b="$2" -v e="$3" '$0==b {skip=1; next} skip && $0==e {skip=0; next} !skip' "$1" > "$1.orbit-new" && mv -f "$1.orbit-new" "$1"
}

uninstall() {
    step uninstall
    [ -f "$OWNER/installed" ] || [ -d "$OWNER" ] || die 'owner-control is not installed'
    [ ! -f "$ROOT/tmp/orbit-maintenance.json" ] || die 'close the Orbit SSH window first'
    if [ -z "${ORBIT_ROOT:-}" ] && [ -f "$OWNER/studio/tailscale.sh" ]; then act sh "$OWNER/studio/tailscale.sh" stop; fi
    if [ -z "${ORBIT_ROOT:-}" ] && [ -f "$OWNER/studio/adblock.sh" ]; then act rm -f "$OWNER/adblock/enabled"; act sh "$OWNER/studio/adblock.sh" stop; fi
    if [ -f "$OWNER/originals-format" ]; then
        work="$ROOT/tmp/orbit-restore"; rm -rf "$work"; mkdir -p "$work"
        tar xzf "$OWNER/original-files.tar.gz" -C "$work"
        for f in $ORIGINAL_FILES; do
            [ -e "$work/$f" ] || continue
            if [ "$DRY" = 1 ]; then say "would restore /etc/$f"; continue; fi
            cp -p "$work/$f" "$ROOT/etc/$f.orbit-restore"; mv -f "$ROOT/etc/$f.orbit-restore" "$ROOT/etc/$f"
        done
        for s in $ISP_SERVICES dropbear; do
            if [ "$DRY" = 1 ]; then say "would restore startup links for $s"; continue; fi
            rm -f "$ROOT/etc/rc.d/"S[0-9][0-9]"$s" "$ROOT/etc/rc.d/"K[0-9][0-9]"$s"
            for link in "$work/rc.d/"S[0-9][0-9]"$s" "$work/rc.d/"K[0-9][0-9]"$s"; do [ -L "$link" ] && cp -P "$link" "$ROOT/etc/rc.d/"; done
        done
        rm -rf "$work"
    elif [ -f "$OWNER/restore.sh" ]; then
        say 'legacy installation: using its own restore script'
        act sh "$OWNER/restore.sh"
    else
        die 'no saved originals found; refusing to guess'
    fi
    if [ -z "${ORBIT_ROOT:-}" ] && [ -f "$OWNER/studio/admin-lib.lua" ]; then
        act /usr/bin/lua -e 'local M=dofile("/etc/owner-control/studio/admin-lib.lua"); M.sync_cron({})'
    fi
    act rm -rf "$ROOT/www/owner"
    act rm -f "$ROOT/www/cgi-bin/orbit-admin" "$ROOT/www/cgi-bin/owner-diagnostics" "$ROOT/www/views/owner-diagnostics.js" "$ROOT/www/views/owner-logs.js"
    act rm -f "$ROOT/usr/share/rpcd/acl.d/orbit-owner.json" "$ROOT/usr/share/rpcd/acl.d/owner-diagnostics.json" "$ROOT/usr/share/oui/menu.d/owner-diagnostics.json"
    [ -f "$ROOT/rom/lib/functions/aei_getExt_crInfo" ] && act cp -p "$ROOT/rom/lib/functions/aei_getExt_crInfo" "$ROOT/lib/functions/aei_getExt_crInfo"
    act rm -f "$ROOT/etc/rc.d/S11owner-control" "$ROOT/etc/init.d/owner-control"
    if [ ! -f "$OWNER/originals-format" ]; then
        remove_line_block "$ROOT/etc/rc.local" '# BEGIN owner-control' '# END owner-control'
        for p in $PERSIST_PATHS; do
            if [ "$DRY" = 1 ]; then grep -qxF "$p" "$ROOT/etc/sysupgrade.conf" && say "would remove $p from sysupgrade.conf"; continue; fi
            grep -vxF "$p" "$ROOT/etc/sysupgrade.conf" > "$ROOT/etc/sysupgrade.conf.orbit-new" || true
            mv -f "$ROOT/etc/sysupgrade.conf.orbit-new" "$ROOT/etc/sysupgrade.conf"
        done
    fi
    # Keep one copy of the originals in RAM until the restart, for inspection.
    act cp -p "$OWNER/original-files.tar.gz" "$ROOT/tmp/owner-control-originals.tar.gz"
    act rm -rf "$OWNER" "$ROOT/etc/orbit-dashboard-before.tar.gz"
    act sync
    say 'Orbit and owner control removed. Restart the access point to start the original ISP services again.'
}

case "$MODE" in
    check) preflight;;
    install)
        preflight
        mkdir -p "$OWNER"; chmod 700 "$OWNER"
        save_originals; install_base; install_orbit; lockdown; activate
        step done; say 'Orbit installed.';;
    status) status;;
    uninstall) uninstall;;
    *) die "unknown mode '$MODE' (use check, install, status or uninstall)";;
esac

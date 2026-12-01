"""Build dependency-free router assets and a narrowly scoped persistent installer."""
import base64
import hashlib
import io
import json
import pathlib
import tarfile

SOURCE=pathlib.Path(__file__).resolve().parent
ROOT=SOURCE.parent
BUILD=SOURCE/'build'
BUILD.mkdir(exist_ok=True)
files={}
for name in ['index.html','style.css','app.mjs','core.mjs','transaction.mjs','icons.mjs']:
    deployed=name.replace('.mjs','.js')
    body=(SOURCE/name).read_text(encoding='utf-8').replace('.mjs','.js').encode()
    (BUILD/deployed).write_bytes(body)
    files['studio/web/'+deployed]=body
for name in ['admin.lua','admin-lib.lua','ssh-expire.sh','expiry.lua','scheduled.lua','acl.json','tailscale.sh','adblock.sh']:
    files['studio/'+name]=(SOURCE/name).read_bytes()
boot=(ROOT/'permanent/boot.sh').read_text(encoding='utf-8')
boot=boot.replace("cat /proc/sys/kernel/random/boot_id",'''# Orbit assets are persisted in /etc; the vendor /www overlay is volatile.
if [ -f "$OWNER_ROOT/studio/web/index.html" ]; then
    mkdir -p /www/owner
    for asset in index.html style.css app.js core.js transaction.js icons.js; do
        install_file "studio/web/$asset" "/www/owner/$asset" 644
    done
    install_file studio/admin.lua /www/cgi-bin/orbit-admin 755
    install_file studio/acl.json /usr/share/rpcd/acl.d/orbit-owner.json 644
    /usr/bin/lua "$OWNER_ROOT/studio/scheduled.lua" --sync || logger -t owner-control 'Orbit schedule sync failed'
fi

# Tailscale runs from RAM; start it in the background when the owner chose
# "Start at boot". The runner downloads the pinned, checksum-verified version.
# DNS ad blocking keeps its list in RAM; rebuild it in the background.
if [ -f "$OWNER_ROOT/adblock/enabled" ] && [ -f "$OWNER_ROOT/studio/adblock.sh" ]; then
    /bin/sh "$OWNER_ROOT/studio/adblock.sh" boot </dev/null >/dev/null 2>&1 &
fi
if [ -f "$OWNER_ROOT/tailscale/autostart" ] && [ -f "$OWNER_ROOT/studio/tailscale.sh" ]; then
    /bin/sh "$OWNER_ROOT/studio/tailscale.sh" boot </dev/null >/dev/null 2>&1 &
fi

# rpcd writes a rollback-protected apply to flash and keeps the undo copy in
# RAM, so a power loss inside a timed SSH window keeps its SSH exceptions.
# Repair them at boot; skip while any rollback window is live (installer runs).
if [ -z "$(ls -A /var/run/rpcd/snapshot-files 2>/dev/null)" ] && [ ! -f /tmp/orbit-maintenance.json ]; then
    markers=$(uci -q show firewall | grep -E "\\\\.name='(Orbit maintenance: reject IPv6 SSH|Owner-Maintenance-SSH-IPv6)'$" | cut -d. -f2)
    lan=$(uci -q show firewall | grep -E "\\\\.name='Reject-LAN-SSH'$" | cut -d. -f2)
    if [ -n "$markers" ] || { [ -n "$lan" ] && [ -n "$(uci -q get firewall.$lan.src_ip)" ]; } || [ "$(uci -q get dropbear.@dropbear[0].enable)" = 1 ]; then
        for section in $markers; do uci -q delete firewall.$section; done
        [ -n "$lan" ] && uci -q delete firewall.$lan.src_ip
        if [ -n "$markers" ]; then
            for section in $(uci -q show firewall | grep -E "\\\\.name='Allow-SSH-WAN-IPv[46]'$" | cut -d. -f2); do uci -q set firewall.$section.enabled=1; done
        fi
        uci -q set dropbear.@dropbear[0].enable=0
        uci -q commit firewall; uci -q commit dropbear
        logger -t owner-control 'Repaired SSH settings left by an interrupted maintenance window'
    fi
fi

cat /proc/sys/kernel/random/boot_id''')
files['boot.sh']=boot.encode()
diagnostics=(ROOT/'permanent/owner-diagnostics.js').read_text(encoding='utf-8')
diagnostics=diagnostics.replace("'Owner control enabled. '","'Owner control enabled. '")
needle="'ISP provisioning and remote support are disabled at startup. These settings and diagnostics survive a restart. Check the live service states below.'"
diagnostics=diagnostics.replace(needle,needle+", h('p', { style: { margin: '10px 0 0' } }, [h('a', { attrs: { href: '/owner/' }, style: { color: '#9c426d', fontWeight: '600' } }, 'Open Orbit owner dashboard →')])")
files['owner-diagnostics.js']=diagnostics.encode()
files['owner-log-reader.cgi']=(ROOT/'permanent/owner-log-reader.cgi').read_bytes()
rollback='''#!/bin/sh
set -e
[ -f /etc/orbit-dashboard-before.tar.gz ] || { echo 'Dashboard backup missing'; exit 1; }
[ ! -f /tmp/orbit-maintenance.json ] || { echo 'Close timed SSH before restoring the dashboard'; exit 1; }
trap '/etc/init.d/cron start' EXIT
[ ! -f /etc/owner-control/studio/tailscale.sh ] || sh /etc/owner-control/studio/tailscale.sh stop || true
[ ! -f /etc/owner-control/studio/adblock.sh ] || { rm -f /etc/owner-control/adblock/enabled; sh /etc/owner-control/studio/adblock.sh stop; } || true
# Keep the current log reader: the pre-Orbit copy shows rpcd passwords.
cp /etc/owner-control/owner-log-reader.cgi /tmp/orbit-log-reader.keep
/etc/init.d/cron stop
if [ -f /etc/owner-control/studio/admin-lib.lua ]; then
    /usr/bin/lua -e 'local M=dofile("/etc/owner-control/studio/admin-lib.lua"); M.sync_cron({})'
fi
rm -rf /www/owner
rm -f /www/cgi-bin/orbit-admin /usr/share/rpcd/acl.d/orbit-owner.json
tar xzf /etc/orbit-dashboard-before.tar.gz -C /
cp /tmp/orbit-log-reader.keep /etc/owner-control/owner-log-reader.cgi
rm -f /tmp/orbit-log-reader.keep /tmp/orbit-capture.pcap /tmp/orbit-support.tar.gz
sh /etc/owner-control/boot.sh
echo 'Previous owner diagnostics restored; ISP restrictions preserved.'
'''
files['studio-rollback.sh']=rollback.encode()
archive=io.BytesIO()
with tarfile.open(fileobj=archive,mode='w:gz') as tar:
    for name,body in files.items():
        item=tarfile.TarInfo(name);item.size=len(body);item.mode=0o600
        tar.addfile(item,io.BytesIO(body))
payload=archive.getvalue()
(SOURCE/'payload.tar.gz').write_bytes(payload)
installer='''#!/bin/sh
set -eu
umask 077
OWNER_ROOT=/etc/owner-control
[ -f "$OWNER_ROOT/installed" ] || { echo 'Existing owner-control deployment not found'; exit 1; }
[ ! -f /tmp/orbit-maintenance.json ] || { echo 'Another maintenance session exists'; exit 1; }
mkdir -p /tmp/orbit-studio-install
base64 -d > /tmp/orbit-studio-install/payload.tar.gz <<'ORBIT_PAYLOAD'
'''+base64.b64encode(payload).decode()+'''
ORBIT_PAYLOAD
echo 'PAYLOAD_SHA  /tmp/orbit-studio-install/payload.tar.gz' | sha256sum -c -
tar xzf /tmp/orbit-studio-install/payload.tar.gz -C /tmp/orbit-studio-install
# Syntax-check on the actual Lua 5.1 runtime before changing persistent files.
for file in admin.lua admin-lib.lua expiry.lua scheduled.lua; do
 ORBIT_LUA_FILE="/tmp/orbit-studio-install/studio/$file" /usr/bin/lua -e 'assert(loadfile(os.getenv("ORBIT_LUA_FILE")))'
done
if [ ! -f /etc/orbit-dashboard-before.tar.gz ]; then
 tar czf /tmp/orbit-dashboard-before.tar.gz -C / etc/owner-control etc/sysupgrade.conf
 mv /tmp/orbit-dashboard-before.tar.gz /etc/orbit-dashboard-before.tar.gz
fi
mkdir -p "$OWNER_ROOT/studio"
# Long-running scripts are unlinked first, so running copies keep reading
# their old file instead of the new bytes.
rm -f "$OWNER_ROOT/studio/tailscale.sh" "$OWNER_ROOT/studio/adblock.sh"
cp -R /tmp/orbit-studio-install/studio/. "$OWNER_ROOT/studio/"
cp /tmp/orbit-studio-install/boot.sh "$OWNER_ROOT/boot.sh"
cp /tmp/orbit-studio-install/owner-diagnostics.js "$OWNER_ROOT/owner-diagnostics.js"
cp /tmp/orbit-studio-install/owner-log-reader.cgi "$OWNER_ROOT/owner-log-reader.cgi"
cp /tmp/orbit-studio-install/studio-rollback.sh "$OWNER_ROOT/studio-rollback.sh"
chmod 700 "$OWNER_ROOT/boot.sh" "$OWNER_ROOT/studio-rollback.sh" "$OWNER_ROOT/studio/ssh-expire.sh"
grep -qxF /etc/owner-control/ /etc/sysupgrade.conf || echo /etc/owner-control/ >> /etc/sysupgrade.conf
grep -qxF /etc/orbit-dashboard-before.tar.gz /etc/sysupgrade.conf || echo /etc/orbit-dashboard-before.tar.gz >> /etc/sysupgrade.conf
sh "$OWNER_ROOT/boot.sh"
for file in index.html style.css app.js core.js transaction.js icons.js; do
 cmp "$OWNER_ROOT/studio/web/$file" "/www/owner/$file"
done
cmp "$OWNER_ROOT/studio/admin.lua" /www/cgi-bin/orbit-admin
cmp "$OWNER_ROOT/owner-log-reader.cgi" /www/cgi-bin/owner-diagnostics
cmp "$OWNER_ROOT/owner-diagnostics.js" /www/views/owner-diagnostics.js
cmp "$OWNER_ROOT/studio/acl.json" /usr/share/rpcd/acl.d/orbit-owner.json
echo 'Orbit installed and persistent source copies verified.'
df -k /etc
rm -rf /tmp/orbit-studio-install
'''
installer=installer.replace('PAYLOAD_SHA',hashlib.sha256(payload).hexdigest())
(SOURCE/'install.sh').write_bytes(installer.encode('utf-8'))
hashes={name:hashlib.sha256(body).hexdigest() for name,body in files.items()}
(SOURCE/'build-manifest.json').write_bytes((json.dumps(hashes,indent=2)+'\n').encode('utf-8'))
print(f'Built {len(files)} files, {len(payload)} byte payload')

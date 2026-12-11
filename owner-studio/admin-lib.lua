local json=require 'cjson'
local ubus=require 'ubus'
local M={}
M.json=json
M.root='/etc/owner-control'
M.state='/tmp/orbit-maintenance.json'
M.schedules=M.root..'/studio-schedules.json'
function M.read(path,limit)
 local f=io.open(path,'r');if not f then return nil end
 local s=f:read(limit or 65536);f:close();return s
end
function M.decode(s) local ok,v=pcall(json.decode,s or '');if ok and type(v)=='table' then return v end;return nil end
function M.quote(s)return "'"..tostring(s):gsub("'","'\\''").."'" end
function M.exec(command)local ok=os.execute(command);return ok==0 or ok==true end
function M.capture(command,limit)
 local f=io.popen(command,'r');if not f then return '' end
 local s=f:read(limit or 65536) or '';f:close();return s
end
function M.write(path,value)
 local tmp=path..'.new';local f=assert(io.open(tmp,'w'));assert(f:write(type(value)=='string' and value or json.encode(value)));f:close()
 assert(M.exec('chmod 600 '..M.quote(tmp)));assert(os.rename(tmp,path))
end
function M.connection()return assert(ubus.connect(),'Router bus unavailable') end
function M.call(c,object,method,values)
 local result,err=c:call(object,method,values or {})
 -- Lua ubus returns nil with no error for successful methods with no body
 -- (including this firmware's uci.set, revert, apply and rollback).
 if not result and err and err~=0 then error(object..'.'..method..' failed ('..tostring(err)..')') end
 return result or {}
end
function M.uci(c,sid,method,values)
 values=values or {};values.ubus_rpc_session=sid;return M.call(c,'uci',method,values)
end
function M.changed(value)
 for _,v in pairs(value.changes or {}) do if type(v)=='table' and next(v) then return true end end
 return false
end
function M.maintenance()return M.decode(M.read(M.state)) end
function M.apply_pending()
 return M.capture('ls -A /var/run/rpcd/snapshot-files 2>/dev/null',8192):match('%S')~=nil
end
function M.close_ssh(expected)
 local s=M.maintenance();if not s or expected and s.nonce~=expected then return false end
 -- Stop the daemon before restoring the firewall, even if the browser is gone.
 M.exec('/etc/init.d/dropbear stop >/dev/null 2>&1')
 local c=M.connection();local ok=pcall(M.uci,c,s.sid,'rollback',{})
 -- rpcd restores the edited delta back to this session after rolling back
 -- saved files. Discard that delta too, so the next review starts clean.
 pcall(M.uci,c,s.sid,'revert',{config='firewall'})
 pcall(M.uci,c,s.sid,'revert',{config='dropbear'})
 c:close()
 -- A second expiry attempt is harmless if rpcd already performed its rollback.
 os.remove(M.state)
 M.exec("logger -t orbit 'Temporary owner SSH closed'")
 return ok
end
M.actions={reboot='/sbin/reboot',['wifi24-off']='/sbin/wifi down wifi0',['wifi24-on']='/sbin/wifi up wifi0',['wifi5-off']='/sbin/wifi down wifi1',['wifi5-on']='/sbin/wifi up wifi1',['restart-dns']='/etc/init.d/dnsmasq restart',['restart-mesh']='/etc/init.d/ezmesh restart'}
-- ISP management services the owner may switch on or off. Each entry lists
-- the saved UCI flags the original firmware used; the rest are autostart-only.
-- Dropbear is excluded: SSH stays behind the timed maintenance window.
M.isp={
 easycwmpd={'easycwmp.@local[0].enable','easycwmp.@acs[0].periodic_enable','easycwmp.@acs[0].heart_enable'},
 fpt_agent={'fpt_agent.global.enabled'},
 bulkdatad={'bulkdata.local.bulkdata_enable','bulkdata.local.periodic_statistics_enable'},
 tr069_stund={},tr069_udp={},tr069_udpechoclient={},remotegui={},rtty={},obuspa={}
}
function M.set_isp(name,enabled)
 local flags=M.isp[name];if not flags then error('Unsupported ISP service') end
 local init='/etc/init.d/'..name
 if not M.exec('[ -x '..M.quote(init)..' ]') then error('This firmware has no '..name..' service') end
 local value,configs=enabled and '1' or '0',{}
 for _,key in ipairs(flags) do configs[key:match('^([%w_]+)%.')]=true end
 for c in pairs(configs) do
  if M.capture('uci -q changes '..M.quote(c)..' 2>/dev/null',4096):match('%S') then error('Unsaved command-line changes exist for '..c) end
 end
 for _,key in ipairs(flags) do
  if not M.exec('uci -q get '..M.quote(key)..' >/dev/null 2>&1') then error('This firmware has no '..key..' setting') end
 end
 local ok,err=pcall(function()
  for _,key in ipairs(flags) do assert(M.exec('uci -q set '..M.quote(key..'='..value)),'Unable to set '..key) end
  for c in pairs(configs) do assert(M.exec('uci -q commit '..M.quote(c)),'Unable to save '..c) end
 end)
 if not ok then for c in pairs(configs) do M.exec('uci -q revert '..M.quote(c)) end;error(err) end
 if enabled then
  M.exec(init..' enable >/dev/null 2>&1')
  M.exec(init..' start </dev/null >/tmp/orbit-service.log 2>&1 &')
 else
  M.exec(init..' stop >/dev/null 2>&1')
  M.exec(init..' disable >/dev/null 2>&1')
 end
 M.exec('logger -t orbit '..M.quote('Owner '..(enabled and 'enabled' or 'disabled')..' ISP service '..name))
 return {service=name,enabled=M.exec(init..' enabled')}
end
-- Packet capture: fixed interfaces, bounded packets and time, private /tmp
-- file returned only through this authenticated backend (the stock page
-- writes captures into the public /www tree instead).
M.capture_file='/tmp/orbit-capture.pcap'
M.capture_pid='/tmp/orbit-capture.pid'
M.capture_ifaces={['br-lan']=true,eth0=true,eth1=true,ath0=true,ath1=true}
function M.capture_running()
 local pid=(M.read(M.capture_pid) or ''):match('^(%d+)')
 return pid~=nil and M.exec('kill -0 '..pid..' 2>/dev/null'),pid
end
function M.capture_start(iface,packets,seconds)
 if not M.capture_ifaces[iface] then error('Unsupported capture interface') end
 if type(packets)~='number' or packets<10 or packets>5000 or packets~=math.floor(packets) then error('Packets must be 10-5000') end
 if type(seconds)~='number' or seconds<5 or seconds>120 or seconds~=math.floor(seconds) then error('Duration must be 5-120 seconds') end
 if M.capture_running() then error('A capture is already running') end
 if not M.exec('command -v tcpdump >/dev/null 2>&1') then error('tcpdump is not available on this firmware') end
 os.remove(M.capture_file)
 local script=string.format('umask 077; tcpdump -i %s -c %d -s 1600 -U -w %s >/dev/null 2>&1 & p=$!; echo $p > %s; (sleep %d; kill $p 2>/dev/null) </dev/null >/dev/null 2>&1 & t=$!; wait $p; kill $t 2>/dev/null; rm -f %s',
  M.quote(iface),packets,M.capture_file,M.capture_pid,seconds,M.capture_pid)
 assert(M.exec('/bin/sh -c '..M.quote(script)..' </dev/null >/dev/null 2>&1 &'),'Unable to start capture')
 M.exec('sleep 1')
 local status=M.capture_status()
 if not status.running and not status.available then error('The capture could not start on '..iface) end
 M.exec('logger -t orbit '..M.quote('Owner packet capture on '..iface))
 return status
end
function M.capture_status()
 local running=M.capture_running()
 local size=tonumber(M.capture('wc -c < '..M.capture_file..' 2>/dev/null',64):match('%d+') or '')
 return {running=running,size=size or 0,available=(size or 0)>24}
end
function M.capture_stop()
 local running,pid=M.capture_running()
 if running then M.exec('kill '..pid..' 2>/dev/null') end
 M.exec('sleep 1');return M.capture_status()
end
-- Support bundle: fixed read-only commands; UCI values whose option names
-- look secret (keys, passwords, PSKs, vendor SSID overrides) are redacted.
M.support_file='/tmp/orbit-support.tar.gz'
function M.support_bundle()
 local script=[==[
set +e
umask 077
d=/tmp/orbit-support; rm -rf $d $OUT; mkdir -p $d
run(){ n=$1; shift; ( "$@" ) > "$d/$n.txt" 2>&1; }
run logread logread
run dmesg dmesg
run processes sh -c "ps w | awk '{print \$1, \$2, \$3, \$4, \$5}'"
run memory free
run storage df -k
run uptime uptime
run cpuinfo cat /proc/cpuinfo
run addresses ip addr
run routes ip route
run routes6 ip -6 route
run bridge brctl show
run arp cat /proc/net/arp
run sockets netstat -ln
run startup ls -l /etc/rc.d
run crontab crontab -l
run board ubus -t 5 call system board
run system_info ubus -t 5 call system info
run reboot_history ubus -t 5 call reboot history
run firmware_history ubus -t 5 call firmware history
run iwinfo iwinfo
run clients_24 iwinfo ath0 assoclist
run clients_5 iwinfo ath1 assoclist
run temperatures ubus -t 5 call data_repo.device_info.temperature getSensorStatus
uci export 2>/dev/null | awk '
 /^[ \t]*(option|list)[ \t]/ { n=$2; if (tolower(n) ~ /(key|pass|psk|secret|token|pin|auth|override|crypt|cert|kh|wps|ucpk|user|url|acs)/) { print "\t" $1 " " n " <redacted>"; next } }
 { print }' > $d/uci-redacted.txt
# Command output can embed secrets too (wireless status includes keys).
# The vendor rpcd also logs login attempts as password=/ptrname= pairs.
for f in $d/*.txt; do
 case "$f" in *uci-redacted.txt) continue;; esac
 grep -v -i -E '(pass(word|phrase)?|psk|secret|token|ptrname|wps_?pin|ucpk|r[01]kh|(^|[^a-z])key[0-9]?)[[:space:]"]*[=:]' "$f" > "$f.clean"; mv "$f.clean" "$f"
done
tar czf $OUT -C /tmp orbit-support; rm -rf $d
]==]
 assert(M.exec('OUT='..M.support_file..' /bin/sh -c '..M.quote(script)..' </dev/null >/dev/null 2>&1'),'Unable to build support bundle')
 return M.support_file
end
-- Root password via BusyBox passwd; the value goes through stdin only.
function M.set_root_password(password)
 if type(password)~='string' or #password<8 or #password>63 or password:find('[%z\1-\31\127]') then error('Use 8-63 characters without control characters') end
 -- Lua 5.1 popen:close() does not report the exit status, so record it.
 local f=assert(io.popen('passwd root >/tmp/orbit-passwd.log 2>&1; echo "rc=$?" >>/tmp/orbit-passwd.log','w'),'Unable to run passwd')
 f:write(password..'\n'..password..'\n');f:close()
 local log=M.read('/tmp/orbit-passwd.log',2048) or '';os.remove('/tmp/orbit-passwd.log')
 if not log:match('rc=0') then error('passwd did not accept the new password') end
 M.exec("logger -t orbit 'Owner changed the root password'")
 return {changed=true}
end
-- Owner nicknames for devices, keyed by lower-case MAC address.
M.names_file=M.root..'/studio-names.json'
function M.get_names()
 local v=M.decode(M.read(M.names_file,32768));return v and v.names or {}
end
function M.set_name(mac,name)
 if type(mac)~='string' or not mac:lower():match('^%x%x:%x%x:%x%x:%x%x:%x%x:%x%x$') then error('Invalid MAC address') end
 if type(name)~='string' or #name>32 or name:find('[%z\1-\31\127<>]') then error('Use up to 32 characters, without < or >') end
 mac=mac:lower();name=name:gsub('^%s+',''):gsub('%s+$','')
 local names,count=M.get_names(),0
 for _ in pairs(names) do count=count+1 end
 if name=='' then names[mac]=nil elseif not names[mac] and count>=128 then error('At most 128 device names are supported') else names[mac]=name end
 M.write(M.names_file,{names=next(names) and names or nil})
 return {names=names}
end
function M.get_schedules()
 local v=M.decode(M.read(M.schedules,16384));return v and v.schedules or {}
end
function M.sync_cron(schedules)
 local old,lines,inside=M.capture('crontab -l 2>/dev/null',32768),{},false
 for line in (old..'\n'):gmatch('(.-)\n') do
  if line=='# BEGIN ORBIT SCHEDULES' then inside=true
  elseif line=='# END ORBIT SCHEDULES' then inside=false
  elseif not inside and line~='' then lines[#lines+1]=line end
 end
 lines[#lines+1]='# BEGIN ORBIT SCHEDULES'
 for _,s in ipairs(schedules) do
  if s.enabled then
   local days={};for _,d in ipairs(s.days) do days[#days+1]=tostring(d) end
   lines[#lines+1]=string.format('%d %d * * %s /usr/bin/lua /etc/owner-control/studio/scheduled.lua %s # orbit-owner',s.minute,s.hour,table.concat(days,','),s.id)
  end
 end
 lines[#lines+1]='# END ORBIT SCHEDULES'
 M.write('/tmp/orbit-crontab.new',table.concat(lines,'\n')..'\n')
 assert(M.exec('crontab /tmp/orbit-crontab.new'),'Unable to update scheduler')
 os.remove('/tmp/orbit-crontab.new')
end
-- Tailscale: the runner script owns download, verification and the daemon.
-- The backend talks to tailscaled's local API over its Unix socket with
-- fixed paths only; the browser never chooses a URL, version or checksum.
M.ts_root=M.root..'/tailscale'
M.ts_ram='/tmp/orbit-tailscale'
M.ts_script='/etc/owner-control/studio/tailscale.sh'
-- This firmware's curl has no Unix-socket support, so control goes through
-- Tailscale's own CLI (kept in RAM next to tailscaled) with fixed arguments.
local TS_CLI='/tmp/orbit-tailscale/tailscale --socket=/var/run/tailscale/tailscaled.sock'
local function ts_cli(args,limit)
 return M.capture(TS_CLI..' '..args..' 2>/dev/null',limit or 524288)
end
local function ts_pinned()
 local s=M.read(M.ts_root..'/pinned',512) or ''
 return s:match('VERSION=(%d+%.%d+%.%d+)'),s:match('SHA256=(%x+)')
end
local function ts_pid(name)
 local pid=(M.read(M.ts_ram..'/'..name..'.pid',32) or ''):match('^(%d+)')
 return pid and M.exec('kill -0 '..pid..' 2>/dev/null')
end
local function lan_cidr(conn)
 local st=M.call(conn,'network.interface.lan','status',{})
 local a=(st['ipv4-address'] or {})[1];if not a then error('LAN IPv4 address unavailable') end
 local n=0;for x in a.address:gmatch('%d+') do n=n*256+tonumber(x) end
 local size=2^(32-a.mask);n=math.floor(n/size)*size
 local o={};for i=4,1,-1 do o[i]=tostring(n%256);n=math.floor(n/256) end
 return table.concat(o,'.')..'/'..a.mask
end
function M.ts_status(conn)
 local version,sha=ts_pinned()
 local r={pinned=version,binary=(M.read(M.ts_ram..'/binary-version',32) or ''):match('[%d%.]+'),
  progress=(M.read(M.ts_ram..'/progress',64) or ''):match('^(%S+)'),wanted=M.exec('[ -f '..M.ts_ram..'/wanted ]'),
  autostart=M.exec('[ -f '..M.ts_root..'/autostart ]'),daemon=ts_pid('tailscaled')==true,supervisor=ts_pid('supervisor')==true,
  latest=M.decode(M.read(M.ts_ram..'/latest.json',1024)),log=M.read(M.ts_ram..'/log',4096)}
 local ok,lan=pcall(lan_cidr,conn);if ok then r.lan=lan end
 if r.daemon then
  local st=M.decode(ts_cli('status --json'))
  if st then
   -- JSON null decodes to a cjson sentinel, not nil; keep only real values.
   local tab=function(v) return type(v)=='table' and v or nil end
   local str=function(v) return type(v)=='string' and v~='' and v or nil end
   local self=tab(st.Self) or {};local peers=0;for _ in pairs(tab(st.Peer) or {}) do peers=peers+1 end
   r.state=str(st.BackendState);r.auth_url=str(st.AuthURL);r.version=str(st.Version);r.health=tab(st.Health)
   r.self={name=str(self.HostName),dns=str(self.DNSName),ips=tab(self.TailscaleIPs),online=self.Online==true};r.peers=peers
   r.tailnet=tab(st.CurrentTailnet) and str(st.CurrentTailnet.Name) or nil
  end
  local prefs=M.decode(ts_cli('debug prefs'))
  if prefs then r.routes=type(prefs.AdvertiseRoutes)=='table' and prefs.AdvertiseRoutes or {};r.want_running=prefs.WantRunning==true end
 end
 return r
end
function M.ts_check()
 local out=M.capture('curl -fsS -m 20 "https://pkgs.tailscale.com/stable/?mode=json" 2>/dev/null',65536)
 local d=M.decode(out);local v=d and d.TarballsVersion
 if type(v)~='string' or not v:match('^%d+%.%d+%.%d+$') or not d.Tarballs or d.Tarballs.arm~=('tailscale_'..v..'_arm.tgz') then error('Could not read the latest Tailscale release') end
 local sha=M.capture('curl -fsS -m 20 "https://pkgs.tailscale.com/stable/tailscale_'..v..'_arm.tgz.sha256" 2>/dev/null',256):match('^(%x+)')
 if not sha or #sha~=64 then error('Could not read the release checksum') end
 local latest={version=v,sha256=sha:lower(),checked=os.time()}
 M.exec('mkdir -p '..M.ts_ram);M.write(M.ts_ram..'/latest.json',latest)
 return latest
end
function M.ts_install()
 local latest=M.decode(M.read(M.ts_ram..'/latest.json',1024))
 if not latest or type(latest.version)~='string' or not latest.version:match('^%d+%.%d+%.%d+$') or type(latest.sha256)~='string' or not latest.sha256:match('^%x+$') or #latest.sha256~=64 then error('Check for the latest version first') end
 if os.time()-(tonumber(latest.checked) or 0)>3600 then error('The version check is over an hour old; check again') end
 if ts_pid('install') then error('A download is already running') end
 local mem=tonumber(M.capture("awk '/MemAvailable/{print $2}' /proc/meminfo",32):match('%d+') or '')
 if mem and mem<100000 then error('Not enough free memory for Tailscale (about 100 MB needed)') end
 M.exec('mkdir -p '..M.ts_root)
 M.write(M.ts_root..'/pinned','VERSION='..latest.version..'\nSHA256='..latest.sha256..'\n')
 M.write(M.ts_ram..'/progress','downloading '..latest.version)
 assert(M.exec('/bin/sh -c '..M.quote('echo $$ > '..M.ts_ram..'/install.pid; exec /bin/sh '..M.ts_script..' install')..' </dev/null >/dev/null 2>&1 &'),'Unable to start the download')
 M.exec('logger -t orbit '..M.quote('Owner installing Tailscale '..latest.version))
 return {installing=latest.version}
end
function M.ts_run(on)
 if on then
  if not ts_pinned() then error('Install Tailscale first') end
  assert(M.exec('/bin/sh '..M.ts_script..' start </dev/null >/dev/null 2>&1'),'Unable to start Tailscale')
 else
  M.exec('/bin/sh '..M.ts_script..' stop </dev/null >/dev/null 2>&1')
 end
 M.exec('logger -t orbit '..M.quote('Owner '..(on and 'started' or 'stopped')..' Tailscale'))
 return {wanted=on}
end
function M.ts_autostart(on)
 M.exec('mkdir -p '..M.ts_root)
 if on then M.write(M.ts_root..'/autostart','1') else os.remove(M.ts_root..'/autostart') end
 return {autostart=on}
end
local function ts_need_daemon() if not ts_pid('tailscaled') then error('Start Tailscale first') end end
function M.ts_login(conn,share)
 ts_need_daemon()
 local routes=share and lan_cidr(conn) or ''
 local hostname=((M.call(conn,'system','board',{}).hostname or 'orbit-ap'):gsub('[^%w%-]','-'))
 local out=M.ts_ram..'/up.out'
 -- One sign-in attempt at a time; 'up' waits for the browser sign-in.
 local old=(M.read(M.ts_ram..'/up.pid',32) or ''):match('^(%d+)')
 if old then M.exec('kill '..old..' 2>/dev/null') end
 os.remove(out)
 -- Orbit's firewall draft handles forwarding; keep Tailscale away from
 -- iptables and the access point's resolver.
 local cmd='echo $$ > '..M.ts_ram..'/up.pid; exec '..TS_CLI..' up --reset --accept-dns=false --accept-routes=false --netfilter-mode=off --hostname='..M.quote(hostname)..' --advertise-routes='..M.quote(routes)..' --timeout=15m >'..out..' 2>&1'
 assert(M.exec('/bin/sh -c '..M.quote(cmd)..' </dev/null >/dev/null 2>&1 &'),'Unable to start sign-in')
 for _=1,20 do
  M.exec('sleep 1')
  local text=M.read(out,8192) or ''
  local url=text:match('(https://login%.tailscale%.com/%S+)')
  if url then return {auth_url=url} end
  local st=M.decode(ts_cli('status --json'))
  if st and st.BackendState=='Running' then return {state='Running'} end
  if text:match('[Ee]rror') then error((text:gsub('%s+$',''):sub(1,300))) end
 end
 error('Tailscale did not return a sign-in link; check the Internet connection')
end
function M.ts_logout() ts_need_daemon();ts_cli('logout',4096);M.exec("logger -t orbit 'Owner signed Tailscale out'");return {logged_out=true} end
function M.ts_share(conn,on)
 ts_need_daemon()
 local routes=on and lan_cidr(conn) or ''
 local f=io.popen(TS_CLI..' set --advertise-routes='..M.quote(routes)..' 2>&1; echo "rc=$?"','r')
 local text=f and f:read('*a') or '';if f then f:close() end
 if not text:match('rc=0') then error('Tailscale did not accept the route change: '..text:gsub('rc=%d+',''):sub(1,200)) end
 local prefs=M.decode(ts_cli('debug prefs'))
 return {routes=prefs and type(prefs.AdvertiseRoutes)=='table' and prefs.AdvertiseRoutes or {}}
end
-- Wake-on-LAN. iperf here cannot send broadcasts, so the magic packet is
-- sent as unicast to the target MAC through a temporary on-link route and
-- permanent neighbour entry for a documentation address (192.0.2.9, never
-- used on real networks); both are removed straight away.
function M.wake(mac)
 if type(mac)~='string' then error('Invalid MAC address') end
 mac=mac:lower()
 if not mac:match('^%x%x:%x%x:%x%x:%x%x:%x%x:%x%x$') then error('Invalid MAC address') end
 local bytes={};for h in mac:gmatch('%x%x') do bytes[#bytes+1]=tonumber(h,16) end
 if bytes[1]%2==1 or mac=='00:00:00:00:00:00' then error('Use a device (unicast) MAC address') end
 if not M.exec('command -v iperf >/dev/null 2>&1') then error('This firmware has no packet sender for Wake-on-LAN') end
 local m=string.char(unpack(bytes))
 M.write('/tmp/orbit-wol.bin',string.rep('\0',128)..string.rep('\255',6)..string.rep(m,16)..string.rep('\0',26))
 local script='ip route replace 192.0.2.9/32 dev br-lan && ip neigh replace 192.0.2.9 lladdr '..mac..' dev br-lan nud permanent && iperf -u -c 192.0.2.9 -p 9 -l 256 -F /tmp/orbit-wol.bin -n 256 -t 1 >/tmp/orbit-wol.log 2>&1; rc=$?; ip neigh del 192.0.2.9 dev br-lan 2>/dev/null; ip route del 192.0.2.9/32 dev br-lan 2>/dev/null; rm -f /tmp/orbit-wol.bin; exit $rc'
 local ok=M.exec('/bin/sh -c '..M.quote(script))
 local log=M.read('/tmp/orbit-wol.log',2048) or '';os.remove('/tmp/orbit-wol.log')
 if not ok or not log:match('Sent %d+ datagram') then error('The magic packet could not be sent') end
 M.exec('logger -t orbit '..M.quote('Owner sent Wake-on-LAN to '..mac))
 return {sent=true,mac=mac}
end
-- Local speed test: a time-limited iperf3 server on the LAN address. Each
-- test runs a fresh one-off server (-1) writing JSON; a watchdog ends the
-- window. Only the last ten results are kept, in RAM.
M.iperf_dir='/tmp/orbit-iperf'
local function lan_address(conn)
 local a=(M.call(conn,'network.interface.lan','status',{})['ipv4-address'] or {})[1]
 if not a or type(a.address)~='string' or not a.address:match('^%d+%.%d+%.%d+%.%d+$') then error('LAN IPv4 address unavailable') end
 return a.address
end
local function iperf_pid(name)
 local pid=(M.read(M.iperf_dir..'/'..name..'.pid',32) or ''):match('^(%d+)')
 return pid and M.exec('kill -0 '..pid..' 2>/dev/null') and pid or nil
end
function M.iperf_stop()
 for _,n in ipairs({'watchdog','loop','server'}) do local pid=iperf_pid(n);if pid then M.exec('kill '..pid..' 2>/dev/null') end end
 M.exec('rm -f '..M.iperf_dir..'/*.pid '..M.iperf_dir..'/deadline '..M.iperf_dir..'/run.json')
 return M.iperf_status()
end
function M.iperf_start(conn,minutes)
 if minutes~=5 and minutes~=15 and minutes~=30 then error('Choose 5, 15 or 30 minutes') end
 if not M.exec('command -v iperf3 >/dev/null 2>&1') then error('This firmware has no iperf3') end
 if iperf_pid('loop') then M.iperf_stop() end
 if M.capture('netstat -ln 2>/dev/null | grep ":5201 "',1024):match('%S') then error('Port 5201 is already in use') end
 local ip=lan_address(conn)
 local deadline=os.time()+minutes*60
 M.exec('mkdir -p '..M.iperf_dir..' && chmod 700 '..M.iperf_dir)
 M.write(M.iperf_dir..'/deadline',tostring(deadline))
 local D=M.iperf_dir
 local loop=string.format([==[echo $$ > %s/loop.pid
while [ "$(date +%%s)" -lt %d ]; do
 iperf3 -s -1 -J -B %s -p 5201 --rcv-timeout 15000 > %s/run.json 2>/dev/null & p=$!; echo $p > %s/server.pid; wait $p
 if grep -q '"remote_host"' %s/run.json 2>/dev/null && ! grep -q '"error"' %s/run.json 2>/dev/null; then mv %s/run.json %s/r-$(date +%%s).json; ls -t %s/r-*.json | tail -n +11 | xargs rm -f 2>/dev/null; fi
 rm -f %s/run.json
done
rm -f %s/loop.pid %s/server.pid %s/deadline]==],D,deadline,ip,D,D,D,D,D,D,D,D,D,D,D)
 assert(M.exec('/bin/sh -c '..M.quote(loop)..' </dev/null >/dev/null 2>&1 &'),'Unable to start the iperf3 server')
 local watchdog=string.format('echo $$ > %s/watchdog.pid; sleep %d; for n in loop server; do p=$(cat %s/$n.pid 2>/dev/null); [ -n "$p" ] && kill $p 2>/dev/null; done; rm -f %s/*.pid %s/deadline',D,minutes*60+2,D,D,D)
 assert(M.exec('/bin/sh -c '..M.quote(watchdog)..' </dev/null >/dev/null 2>&1 &'),'Unable to start the timer')
 M.exec('sleep 1')
 M.exec('logger -t orbit '..M.quote('Owner started a '..minutes..'-minute iperf3 speed test server'))
 return M.iperf_status(conn)
end
local function num(v) return type(v)=='number' and v or nil end
function M.iperf_status(conn)
 local r={running=iperf_pid('loop')~=nil,deadline=tonumber(M.read(M.iperf_dir..'/deadline',32) or ''),port=5201,results={}}
 if r.deadline then r.deadline=r.deadline*1000 end
 if conn then local ok,ip=pcall(lan_address,conn);if ok then r.address=ip end end
 local files=M.capture('ls -t '..M.iperf_dir..'/r-*.json 2>/dev/null',4096)
 for f in files:gmatch('[^\n]+') do
  local d=M.decode(M.read(f,1048576))
  if d and type(d.start)=='table' and type(d['end'])=='table' then
   local st,e=d.start,d['end'];local ts=type(st.test_start)=='table' and st.test_start or {}
   local c=type(st.connected)=='table' and type(st.connected[1])=='table' and st.connected[1] or {}
   local recv=type(e.sum_received)=='table' and e.sum_received or {};local sent=type(e.sum_sent)=='table' and e.sum_sent or {}
   local item={time=type(st.timestamp)=='table' and num(st.timestamp.timesecs) or nil,client=type(c.remote_host)=='string' and c.remote_host or nil,
    protocol=type(ts.protocol)=='string' and ts.protocol or 'TCP',streams=num(ts.num_streams),duration=num(recv.seconds) or num(ts.duration),
    reverse=ts.reverse==1,bidir=ts.bidir==1,bps=num(recv.bits_per_second),retransmits=num(sent.retransmits)}
   -- In reverse (download) tests the access point sends, and its own JSON
   -- carries only the sent rate; the receiver figure is the client's.
   if item.reverse and not (item.bps and item.bps>0) then item.bps=num(sent.bits_per_second) end
   if not item.reverse then item.retransmits=nil end
   if item.bidir then
    local rr=type(e.sum_received_bidir_reverse)=='table' and e.sum_received_bidir_reverse or {}
    item.bps_reverse=num(rr.bits_per_second)
   end
   if type(e.sum)=='table' then item.jitter_ms=num(e.sum.jitter_ms);item.lost_percent=num(e.sum.lost_percent);item.bps=item.bps or num(e.sum.bits_per_second) end
   if item.client and (item.bps or 0)>0 then r.results[#r.results+1]=item end
  end
 end
 return r
end
-- Histories the owner may clear. Fixed kinds and fixed paths only. The
-- firmware's {"records":[...]} files are emptied in place (same inode and
-- mode); restart and firmware records keep one copy of the previous file.
M.history_copies=M.root..'/history'
local record_files={speedtest='/etc/speedtest.json',restarts='/etc/reboothistory.json',firmware='/etc/fwhistory.json'}
local function records(path)
 local d=M.decode(M.read(path,262144))
 if not d or type(d.records)~='table' then return nil end
 return #d.records
end
local function kb(cmd) return tonumber(M.capture('{ '..cmd..'; } 2>/dev/null',64):match('^%s*(%d+)') or '') or 0 end
function M.history_info()
 return {
  speedtest={count=records(record_files.speedtest),storage='flash'},
  restarts={count=records(record_files.restarts),storage='flash'},
  firmware={count=records(record_files.firmware),storage='flash'},
  iperf={count=kb('ls '..M.iperf_dir..'/r-*.json 2>/dev/null | wc -l'),storage='RAM'},
  traffic={kb=kb('du -sk /tmp/rrd | cut -f1'),storage='RAM'},
  logs={kb=math.floor(kb('wc -c < /var/log/messages')/1024),storage='RAM'},
  crashdumps={kb=kb('du -sk /aeimnt/rt_app/crash_dump | cut -f1'),count=kb('ls /aeimnt/rt_app/crash_dump/*/*.core.gz 2>/dev/null | wc -l'),storage='flash'},
 }
end
function M.history_clear(kind)
 local file=record_files[kind]
 if file then
  if records(file)==nil then error('The firmware history file has an unexpected format; nothing was changed') end
  if kind~='speedtest' then
   M.exec('mkdir -p '..M.history_copies..' && chmod 700 '..M.history_copies)
   assert(M.exec('cp '..file..' '..M.history_copies..'/'..kind..'-before-clear.json'),'Unable to keep a copy')
  end
  M.write('/tmp/orbit-history.json','{"records":[]}\n')
  assert(M.exec('cat /tmp/orbit-history.json > '..file),'Unable to clear '..kind)
  os.remove('/tmp/orbit-history.json')
 elseif kind=='iperf' then M.exec('rm -f '..M.iperf_dir..'/r-*.json')
 elseif kind=='traffic' then
  local running=M.exec('pidof collectd >/dev/null 2>&1')
  if running then M.exec('/etc/init.d/collectd stop >/dev/null 2>&1') end
  M.exec('rm -rf /tmp/rrd/*')
  if running then M.exec('/etc/init.d/collectd start >/dev/null 2>&1') end
 elseif kind=='logs' then
  M.exec(': > /var/log/messages; dmesg -c >/dev/null 2>&1; /etc/init.d/log restart >/dev/null 2>&1')
 elseif kind=='crashdumps' then
  M.exec('rm -f /aeimnt/rt_app/crash_dump/*/*.core.gz')
 else error('Unknown history') end
 M.exec('logger -t orbit '..M.quote('Owner cleared '..kind..' history'))
 return M.history_info()
end
-- DNS ad blocking: fixed list and upstream catalogues; the runner script does
-- the download and loading. Settings are a small key=value file plus an
-- allowlist of validated domains (at most 200).
M.adblock_root=M.root..'/adblock'
M.adblock_ram='/tmp/orbit-adblock'
M.adblock_script='/etc/owner-control/studio/adblock.sh'
M.adblock_lists={['adguard-dns']=true,['oisd-big']=true,['oisd-small']=true,['hagezi-light']=true,['hagezi-pro-mini']=true,['hagezi-normal']=true,stevenblack=true}
M.adblock_addons={hostsvn=true,abpvn=true,peterlowe=true,['native-amazon']=true,['native-apple']=true,['native-huawei']=true,['native-lgwebos']=true,['native-oppo-realme']=true,['native-roku']=true,['native-samsung']=true,['native-tiktok']=true,['native-vivo']=true,['native-winoffice']=true,['native-xiaomi']=true}
M.adblock_upstreams={google=true,cloudflare=true,quad9=true}
M.adblock_intervals={daily=true,weekly=true,manual=true}
local function ab_settings()
 local s=M.read(M.adblock_root..'/settings',512) or ''
 local addons={};for a in (s:match('addons=([%w%-,]*)') or ''):gmatch('[%w%-]+') do if M.adblock_addons[a] then addons[#addons+1]=a end end
 return {list=s:match('list=([%w%-]+)') or 'hagezi-light',upstream=s:match('upstream=([%w%-]+)') or 'google',interval=s:match('interval=(%a+)') or 'daily',addons=addons}
end
local function ab_allow()
 local out={};for line in (M.read(M.adblock_root..'/allow',16384) or ''):gmatch('[^\n]+') do out[#out+1]=line end;return out
end
local function valid_domain(d)
 return type(d)=='string' and #d<=253 and d:match('^[a-z0-9_]') and d:match('^[a-z0-9_.-]+$') and d:match('%.[a-z0-9_-]+$') and not d:find('%.%.') and not d:match('^[%d.]+$')
end
local function ab_run(cmd)
 assert(M.exec('/bin/sh '..M.adblock_script..' '..cmd..' </dev/null >/dev/null 2>&1 &'),'Unable to start the ad-blocking task')
end
function M.adblock_status()
 local st=ab_settings()
 local r={enabled=M.exec('[ -f '..M.adblock_root..'/enabled ]'),list=st.list,upstream=st.upstream,interval=st.interval,addons=st.addons,allow=ab_allow(),

  state=(M.read(M.adblock_ram..'/state',32) or 'off'):match('^(%a+)') or 'off',
  domains=tonumber((M.read(M.adblock_ram..'/count',32) or ''):match('%d+') or ''),
  updated=tonumber((M.read(M.adblock_ram..'/updated',32) or ''):match('%d+') or ''),
  loaded=M.exec('[ -f /tmp/dnsmasq.d/orbit-adblock.conf ]'),
  log=M.read(M.adblock_ram..'/log',2048)}
 local period=({daily=86400,weekly=604800})[st.interval]
 if r.enabled and r.updated and period then r.next=r.updated+period end
 local pid=M.capture('pidof dnsmasq',64):match('^(%d+)')
 if pid then r.dnsmasq_kb=tonumber(M.capture('grep VmRSS /proc/'..pid..'/status',128):match('(%d+)') or '') end
 r.mem_available_kb=tonumber(M.capture("awk '/MemAvailable/{print $2}' /proc/meminfo",32):match('%d+') or '')
 return r
end
function M.adblock_set(enabled,list,upstream,interval,addons)
 interval=interval or 'daily'
 if addons~=nil and type(addons)~='table' then error('Invalid add-ons') end
 local picked,seen={},{}
 for _,a in ipairs(addons or {}) do if type(a)~='string' or not M.adblock_addons[a] then error('Unknown add-on list') end;if not seen[a] then seen[a]=true;picked[#picked+1]=a end end
 table.sort(picked)
 local addon_text=table.concat(picked,',')
 if type(enabled)~='boolean' or not M.adblock_lists[list] or not M.adblock_upstreams[upstream] or not M.adblock_intervals[interval] then error('Choose a supported list, upstream and update schedule') end
 local old=ab_settings()
 M.exec('mkdir -p '..M.adblock_root..' && chmod 700 '..M.adblock_root)
 M.write(M.adblock_root..'/settings','list='..list..'\nupstream='..upstream..'\ninterval='..interval..'\naddons='..addon_text..'\n')
 if enabled then
  local need=({['hagezi-normal']=70000,['oisd-big']=80000,['adguard-dns']=80000})[list]
  if need then
   local mem=tonumber(M.capture("awk '/MemAvailable/{print $2}' /proc/meminfo",32):match('%d+') or '')
   if mem and mem<need then error('Not enough free memory for this list (about '..math.floor(need/1000)..' MB free needed); choose a smaller one or stop Tailscale') end
  end
  local was=M.exec('[ -f '..M.adblock_root..'/enabled ]')
  M.write(M.adblock_root..'/enabled','1')
  if not was then ab_run('start')
  elseif old.list~=list or table.concat(old.addons,',')~=addon_text then ab_run('update')
  elseif old.upstream~=upstream then ab_run('rebuild') end
  if was and old.interval~=interval then ab_run('restart') end
 else
  os.remove(M.adblock_root..'/enabled')
  M.exec('/bin/sh '..M.adblock_script..' stop </dev/null >/dev/null 2>&1')
 end
 M.exec('logger -t orbit '..M.quote('Owner '..(enabled and 'enabled' or 'disabled')..' DNS ad blocking ('..list..', '..upstream..')'))
 return M.adblock_status()
end
function M.adblock_update()
 if not M.exec('[ -f '..M.adblock_root..'/enabled ]') then error('Turn ad blocking on first') end
 ab_run('update');M.exec('sleep 1');return M.adblock_status()
end
function M.adblock_allow(domain,remove)
 if type(domain)~='string' then error('Enter a domain') end
 domain=domain:lower():gsub('^%s+',''):gsub('%s+$',''):gsub('%.$','')
 if not valid_domain(domain) then error('Enter a domain like ads.example.com') end
 local list,out,found=ab_allow(),{},false
 for _,d in ipairs(list) do if d==domain then found=true;if not remove then out[#out+1]=d end else out[#out+1]=d end end
 if not remove and not found then if #list>=200 then error('At most 200 allowed domains') end;out[#out+1]=domain end
 M.exec('mkdir -p '..M.adblock_root..' && chmod 700 '..M.adblock_root)
 M.write(M.adblock_root..'/allow',#out>0 and table.concat(out,'\n')..'\n' or '')
 if M.exec('[ -f '..M.adblock_root..'/enabled ]') then ab_run('rebuild') end
 return M.adblock_status()
end
function M.adblock_test(domain)
 if type(domain)~='string' then error('Enter a domain') end
 domain=domain:lower():gsub('^%s+',''):gsub('%s+$',''):gsub('%.$','')
 if not valid_domain(domain) then error('Enter a domain like ads.example.com') end
 -- Find the listed name: the domain itself or any parent.
 local matched
 local d=domain
 while d and d:find('%.') do
  if M.exec('grep -q -x -F '..M.quote(d)..' '..M.adblock_ram..'/domains 2>/dev/null') then matched=d;break end
  d=d:match('^[^.]+%.(.+)$')
 end
 local allowed
 for _,a in ipairs(ab_allow()) do if domain==a or domain:sub(-#a-1)=='.'..a then allowed=a end end
 local answer=M.capture('nslookup '..M.quote(domain)..' 127.0.0.1 2>&1 | tail -n +3',1024)
 return {domain=domain,listed=matched,allowed=allowed,blocked=(matched~=nil and allowed==nil and M.exec('[ -f /tmp/dnsmasq.d/orbit-adblock.conf ]')),answer=answer}
end
-- Ad-blocking statistics (counts only, kept in RAM by adblock.sh).
local function ab_lines(name,limit)
 local out={};for line in (M.read(M.adblock_ram..'/stats/'..name,65536) or ''):gmatch('[^\n]+') do
  local f={};for w in line:gmatch('%S+') do f[#f+1]=w end;out[#out+1]=f;if limit and #out>=limit then break end end
 return out
end
function M.adblock_stats()
 local on=not M.exec('[ -f '..M.adblock_root..'/nostats ]')
 local tot=ab_lines('totals')[1] or {}
 local r={collecting=on,running=M.exec('kill -0 $(cat '..M.adblock_ram..'/stats.pid 2>/dev/null) 2>/dev/null'),
  since=tonumber((M.read(M.adblock_ram..'/stats/since',32) or ''):match('%d+') or ''),updated=tonumber((M.read(M.adblock_ram..'/stats/updated',32) or ''):match('%d+') or ''),
  queries=tonumber(tot[1] or 0) or 0,blocked=tonumber(tot[2] or 0) or 0,hours={},domains={},clients={}}
 for _,f in ipairs(ab_lines('hours')) do r.hours[#r.hours+1]={tonumber(f[1]),tonumber(f[2]),tonumber(f[3])} end
 for _,f in ipairs(ab_lines('domains',25)) do if f[1] and f[1]:match('^[%w%._-]+$') then r.domains[#r.domains+1]={f[1],tonumber(f[2])} end end
 for _,f in ipairs(ab_lines('clients',25)) do if f[1] and f[1]:match('^[%x%.:]+$') then r.clients[#r.clients+1]={f[1],tonumber(f[2]),tonumber(f[3])} end end
 -- Restart the collector if it is supposed to run but died.
 if on and not r.running and M.exec('[ -f '..M.adblock_root..'/enabled ]') then ab_run('stats-start') end
 return r
end
function M.adblock_stats_reset() M.exec('/bin/sh '..M.adblock_script..' stats-reset </dev/null >/dev/null 2>&1');return M.adblock_stats() end
function M.adblock_stats_set(on)
 if type(on)~='boolean' then error('Invalid request') end
 local was=not M.exec('[ -f '..M.adblock_root..'/nostats ]')
 M.exec('mkdir -p '..M.adblock_root)
 if on then os.remove(M.adblock_root..'/nostats') else M.write(M.adblock_root..'/nostats','1') end
 if was~=on and M.exec('[ -f '..M.adblock_root..'/enabled ]') then
  -- dnsmasq logging is part of the generated config: rebuild, then (re)start the collector.
  if on then ab_run('rebuild');ab_run('stats-start') else M.exec('kill $(cat '..M.adblock_ram..'/stats.pid 2>/dev/null) 2>/dev/null');ab_run('rebuild') end
 end
 M.exec('logger -t orbit '..M.quote('Owner turned ad-blocking statistics '..(on and 'on' or 'off')))
 return M.adblock_stats()
end
return M

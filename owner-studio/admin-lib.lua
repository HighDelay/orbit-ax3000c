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
return M

#!/usr/bin/lua
-- Fixed-purpose owner operations. No caller-selected command or filesystem path.
local M=dofile('/etc/owner-control/studio/admin-lib.lua')
local json=M.json
local function reply(code,value)
 local encoded=json.encode(value)
 if value.schedules and not next(value.schedules) then encoded=encoded:gsub('"schedules":{}','"schedules":[]',1) end
 io.write('Status: '..code..'\r\nContent-Type: application/json; charset=utf-8\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n\r\n'..encoded..'\n')
end
local function deny(code,message)reply(code,{error=message});os.exit(0) end
if os.getenv('REQUEST_METHOD')~='POST' then deny('405 Method Not Allowed','POST required') end
-- This vendor uhttpd does not export custom HTTP headers to CGI. Requiring
-- JSON plus the explicit secret SID keeps cookie-free operations off form POSTs.
if not (os.getenv('CONTENT_TYPE') or ''):match('^application/json') then deny('415 Unsupported Media Type','JSON required') end
local origin=os.getenv('HTTP_ORIGIN');if origin and origin~='' and origin:match('^https?://([^/]+)$')~=os.getenv('HTTP_HOST') then deny('403 Forbidden','Same-origin request required') end
local length=tonumber(os.getenv('CONTENT_LENGTH'))
if not length or length<1 or length>4096 or length~=math.floor(length) then deny('413 Content Too Large','Invalid request length') end
local input=M.decode(io.read(length))
if not input then deny('400 Bad Request','Invalid JSON object') end
local sid=input.sid
if type(sid)~='string' or #sid~=32 or not sid:match('^[0-9a-f]+$') then deny('403 Forbidden','Admin login required') end
local conn=M.connection()
local ok,session=pcall(M.call,conn,'session','get',{ubus_rpc_session=sid,keys={'username'}})
if not ok or not session.values or session.values.username~='admin' then deny('403 Forbidden','Admin login required') end
local allowed=M.call(conn,'session','access',{ubus_rpc_session=sid,scope='ubus',object='data_repo.device_info.temperature', ['function']='getSensorStatus'})
if not allowed.access then deny('403 Forbidden','Owner diagnostics permission required') end
local function write_allowed()
 local a=M.call(conn,'session','access',{ubus_rpc_session=sid,scope='uci',object='network',['function']='write'})
 if not a.access then error('Configuration write permission required') end
end
local function ipv4(s)
 if type(s)~='string' then return false end
 local a,b,c,d=s:match('^(%d+)%.(%d+)%.(%d+)%.(%d+)$');if not a then return false end
 for _,v in ipairs({a,b,c,d}) do if #v>3 or tonumber(v)>255 or tostring(tonumber(v))~=v then return false end end
 return true
end
local function active_status()
 local s=M.maintenance()
 if s and os.time()>s.expires+5 then M.close_ssh(s.nonce);s=nil end
 local client=os.getenv('REMOTE_ADDR')
 return s and {active=true,address=s.address,deadline=s.expires*1000,owner=s.sid==sid,configuration_pending=M.apply_pending(),client=client} or {active=false,configuration_pending=M.apply_pending(),client=client}
end
local function no_maintenance()
 if M.maintenance() then error('Close temporary SSH before this operation') end
 if M.apply_pending() then error('Finish the active configuration confirmation window first') end
end
local function open_ssh()
 write_allowed();no_maintenance()
 local address=os.getenv('REMOTE_ADDR')
 if not ipv4(address) then error('Temporary SSH requires a local IPv4 connection') end
 local status=M.call(conn,'network.interface.lan','status',{})
 local lanip=(status['ipv4-address'] or {})[1]
 if not lanip then error('LAN IPv4 configuration unavailable') end
 local function ipnum(s)local n=0;for x in s:gmatch('%d+') do n=n*256+tonumber(x) end;return n end
 local size=2^(32-lanip.mask)
 if math.floor(ipnum(address)/size)~=math.floor(ipnum(lanip.address)/size) then error('Temporary SSH is limited to the local LAN subnet') end
 if M.changed(M.uci(conn,sid,'changes')) then error('Resolve other staged UCI changes first') end
 local firewall=M.uci(conn,sid,'get',{config='firewall'}).values
 local dropbear=M.uci(conn,sid,'get',{config='dropbear'}).values
 local lanrule,sshsection
 for id,v in pairs(firewall) do if v.name=='Reject-LAN-SSH' then if lanrule then error('Ambiguous SSH firewall rule') end;lanrule=id end end
 for id,v in pairs(dropbear) do if v['.type']=='dropbear' then if sshsection then error('Ambiguous SSH daemon configuration') end;sshsection=id end end
 if not lanrule or not sshsection or firewall[lanrule].src_ip or firewall[lanrule].target~='REJECT' or firewall[lanrule].enabled=='0' or dropbear[sshsection].enable~='0' or firewall.orbit_ssh_v6 then error('Expected saved owner SSH restrictions were not found') end
 local staged,applied=false,false
 local success,result=pcall(function()
  staged=true
  M.uci(conn,sid,'set',{config='firewall',section=lanrule,values={src_ip={'!'..address}}})
  for id,v in pairs(firewall) do if v.name=='Allow-SSH-WAN-IPv4' or v.name=='Allow-SSH-WAN-IPv6' then M.uci(conn,sid,'set',{config='firewall',section=id,values={enabled='0'}}) end end
  M.uci(conn,sid,'add',{config='firewall',type='rule',name='orbit_ssh_v6',values={name='Orbit maintenance: reject IPv6 SSH',src='lan',family='ipv6',proto='tcp',dest_port='22',target='REJECT',enabled='1'}})
  M.uci(conn,sid,'set',{config='dropbear',section=sshsection,values={enable='1'}})
  local nonce=(M.read('/proc/sys/kernel/random/uuid') or ''):gsub('%s','')
  if not nonce:match('^[0-9a-f%-]+$') then error('Cannot create maintenance timer') end
  local s={sid=sid,address=address,expires=os.time()+80,nonce=nonce}
  M.write(M.state,s)
  -- Start the independent watchdog before applying or starting the daemon.
  assert(M.exec('/bin/sh /etc/owner-control/studio/ssh-expire.sh '..M.quote(nonce)..' </dev/null >/dev/null 2>&1 &'),'Unable to start maintenance watchdog')
  M.uci(conn,sid,'apply',{rollback=true,timeout=90});applied=true
  assert(M.exec('/etc/init.d/dropbear start >/dev/null 2>&1'),'Unable to start SSH')
  M.exec("logger -t orbit 'Temporary owner SSH opened for one LAN source'")
  return {active=true,address=address,deadline=s.expires*1000}
 end)
 if not success then
  if applied then M.close_ssh()
  elseif staged then
   pcall(M.uci,conn,sid,'revert',{config='firewall'});pcall(M.uci,conn,sid,'revert',{config='dropbear'});os.remove(M.state)
  end
  error(result)
 end
 return result
end
local function schedule_valid(s)
 if type(s)~='table' or not M.actions[s.action] or type(s.hour)~='number' or s.hour<0 or s.hour>23 or s.hour~=math.floor(s.hour) or type(s.minute)~='number' or s.minute<0 or s.minute>59 or s.minute~=math.floor(s.minute) or type(s.days)~='table' or #s.days<1 or #s.days>7 or type(s.enabled)~='boolean' then return false end
 local seen={};for _,d in ipairs(s.days) do if type(d)~='number' or d<0 or d>6 or d~=math.floor(d) or seen[d] then return false end;seen[d]=true end
 return true
end
local services={dnsmasq=true,sysntpd=true,log=true,collectd=true,ezmesh=true,repacd=true,wsplcd=true}
local function action()
 local a=input.action
 if a=='status' then return active_status()
 elseif a=='ssh_open' then return open_ssh()
 elseif a=='ssh_close' then write_allowed();local s=M.maintenance();if s and s.sid~=sid then error('The maintenance window belongs to another admin session') end;M.close_ssh();return {active=false}
 elseif a=='schedule_list' then return {schedules=M.get_schedules()}
 elseif a=='schedule_add' or a=='schedule_delete' then
  write_allowed();no_maintenance()
  local schedules,new=M.get_schedules(),{}
  if a=='schedule_add' then
   if #schedules>=12 then error('At most 12 schedules are supported') end
   local s=input.schedule;if not schedule_valid(s) then error('Invalid schedule: use a supported action, time and unique weekdays') end
   s={action=s.action,hour=s.hour,minute=s.minute,days=s.days,enabled=s.enabled,id=(M.read('/proc/sys/kernel/random/uuid') or ''):gsub('[^0-9a-f]','')}
   if #s.id~=32 then error('Unable to create schedule identifier') end
   for _,v in ipairs(schedules) do new[#new+1]=v end;new[#new+1]=s
  else
   if type(input.id)~='string' or #input.id~=32 or not input.id:match('^[0-9a-f]+$') then error('Invalid schedule identifier') end
   for _,v in ipairs(schedules) do if v.id~=input.id then new[#new+1]=v end end
   if #new==#schedules then error('Schedule not found') end
  end
  M.write(M.schedules,{schedules=new})
  local ok,err=pcall(M.sync_cron,new)
  if not ok then M.write(M.schedules,{schedules=schedules});pcall(M.sync_cron,schedules);error(err) end
  M.exec("logger -t orbit 'Owner schedules updated'");return {schedules=new}
 elseif a=='service' then
  write_allowed();no_maintenance()
  if not services[input.service] or not ({start=true,stop=true,restart=true})[input.method] then error('Unsupported service action') end
  if M.changed(M.uci(conn,sid,'changes')) then error('Resolve staged changes before a service action') end
  M.exec('/etc/init.d/'..input.service..' '..input.method..' </dev/null >/tmp/orbit-service.log 2>&1 &')
  return {requested=true,service=input.service,method=input.method}
 elseif a=='isp_service' then
  write_allowed();no_maintenance()
  if type(input.service)~='string' or not M.isp[input.service] or type(input.enabled)~='boolean' then error('Unsupported ISP service action') end
  if M.changed(M.uci(conn,sid,'changes')) then error('Resolve staged changes before changing ISP services') end
  return M.set_isp(input.service,input.enabled)
 elseif a=='capture_start' then
  write_allowed()
  return M.capture_start(input.iface,input.packets,input.seconds)
 elseif a=='capture_status' then return M.capture_status()
 elseif a=='capture_stop' then write_allowed();return M.capture_stop()
 elseif a=='capture_download' then
  write_allowed()
  if M.capture_running() then error('Stop the capture before downloading it') end
  if not M.capture_status().available then error('No capture is available') end
  return {__raw=M.capture_file,type='application/vnd.tcpdump.pcap',name='orbit-capture.pcap',remove=true}
 elseif a=='support_bundle' then
  write_allowed()
  return {__raw=M.support_bundle(),type='application/gzip',name='orbit-support.tar.gz',remove=true}
 elseif a=='root_password' then
  write_allowed();no_maintenance()
  return M.set_root_password(input.password)
 elseif a=='names_get' then return {names=M.get_names()}
 elseif a=='names_set' then
  write_allowed()
  return M.set_name(input.mac,input.name)
 elseif a=='diagnostic' then
  local host=input.host
  if type(host)~='string' or #host<1 or #host>253 or not host:match('^[A-Za-z0-9][A-Za-z0-9%.:%-]*$') or host:find('%.%.',1,false) then error('Enter a hostname or IP without spaces or shell characters') end
  local tools={ping='ping -c 4 -W 1 ',ping6='ping6 -c 4 -W 1 ',dns='nslookup ',traceroute='traceroute -n -q 1 -w 1 -m 15 ',traceroute6='traceroute6 -n -q 1 -w 1 -m 15 '}
  if not tools[input.tool] then error('Unsupported diagnostic') end
  local limit=input.tool:match('^traceroute') and 22 or 8
  local script=tools[input.tool]..M.quote(host)..' >/tmp/orbit-diagnostic.out 2>&1 & opid=$!; (sleep '..limit..'; kill "$opid" 2>/dev/null) </dev/null >/dev/null 2>&1 & tpid=$!; wait "$opid"; kill "$tpid" 2>/dev/null; true'
  M.exec('/bin/sh -c '..M.quote(script))
  return {output=M.read('/tmp/orbit-diagnostic.out',32768) or 'No diagnostic output'}
 elseif a=='tailscale_status' then return M.ts_status(conn)
 elseif a=='tailscale_check' then write_allowed();return M.ts_check()
 elseif a=='tailscale_install' then write_allowed();return M.ts_install()
 elseif a=='tailscale_run' then write_allowed();if type(input.on)~='boolean' then error('Invalid request') end;return M.ts_run(input.on)
 elseif a=='tailscale_autostart' then write_allowed();if type(input.on)~='boolean' then error('Invalid request') end;return M.ts_autostart(input.on)
 elseif a=='tailscale_login' then write_allowed();return M.ts_login(conn,input.share==true)
 elseif a=='tailscale_logout' then write_allowed();return M.ts_logout()
 elseif a=='tailscale_share' then write_allowed();if type(input.on)~='boolean' then error('Invalid request') end;return M.ts_share(conn,input.on)
 elseif a=='wake' then write_allowed();return M.wake(input.mac)
 elseif a=='iperf_status' then return M.iperf_status(conn)
 elseif a=='iperf_start' then write_allowed();return M.iperf_start(conn,input.minutes)
 elseif a=='iperf_stop' then write_allowed();return M.iperf_stop()
 elseif a=='history_info' then return M.history_info()
 elseif a=='adblock_status' then return M.adblock_status()
 elseif a=='adblock_set' then write_allowed();no_maintenance();return M.adblock_set(input.enabled,input.list,input.upstream,input.interval,input.addons)
 elseif a=='adblock_update' then write_allowed();return M.adblock_update()
 elseif a=='adblock_allow' then write_allowed();return M.adblock_allow(input.domain,input.remove==true)
 elseif a=='adblock_test' then return M.adblock_test(input.domain)
 elseif a=='adblock_stats' then return M.adblock_stats()
 elseif a=='adblock_stats_reset' then write_allowed();return M.adblock_stats_reset()
 elseif a=='adblock_stats_set' then write_allowed();return M.adblock_stats_set(input.on)
 elseif a=='speedtest_state' then return {running=M.exec('pidof speedtest >/dev/null 2>&1')}
 elseif a=='history_clear' then write_allowed();if type(input.kind)~='string' then error('Invalid request') end;return M.history_clear(input.kind)
 end
 error('Unknown owner operation')
end
local mutate=input.action~='status' and input.action~='schedule_list' and input.action~='capture_status' and input.action~='names_get' and input.action~='tailscale_status' and input.action~='iperf_status' and input.action~='history_info' and input.action~='speedtest_state' and input.action~='adblock_status' and input.action~='adblock_test' and input.action~='adblock_stats'
if mutate and not M.exec('mkdir /tmp/orbit-admin-lock 2>/dev/null') then
 -- uhttpd kills CGIs after 60 s; a lock older than that is left over.
 local made=tonumber(M.capture('date -r /tmp/orbit-admin-lock +%s 2>/dev/null',32):match('%d+') or '')
 if not (made and os.time()-made>120 and M.exec('rmdir /tmp/orbit-admin-lock 2>/dev/null') and M.exec('mkdir /tmp/orbit-admin-lock 2>/dev/null')) then deny('409 Conflict','Another owner operation is in progress') end
end
local success,result=pcall(action)
if mutate then M.exec('rmdir /tmp/orbit-admin-lock 2>/dev/null') end
conn:close()
if success and type(result)=='table' and result.__raw then
 -- Fixed backend-owned files only (capture or support bundle), streamed once.
 local f=io.open(result.__raw,'rb')
 if not f then reply('404 Not Found',{error='File is no longer available'}) else
  local size=f:seek('end');f:seek('set',0)
  io.write('Status: 200 OK\r\nContent-Type: '..result.type..'\r\nContent-Disposition: attachment; filename="'..result.name..'"\r\nContent-Length: '..size..'\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n\r\n')
  while true do local chunk=f:read(65536);if not chunk then break end;io.write(chunk) end
  f:close();io.flush()
  if result.remove then os.remove(result.__raw) end
 end
elseif success then reply('200 OK',result) else
 -- Strip local source paths/line numbers from recoverable validation errors.
 local msg=tostring(result):gsub('^.-:%d+: ','');reply('400 Bad Request',{error=msg})
end

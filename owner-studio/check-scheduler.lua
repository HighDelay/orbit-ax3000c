package.preload.cjson=function()return {} end
package.preload.ubus=function()return {} end
local M=dofile('owner-studio/admin-lib.lua')
local content,commands='',{}
M.capture=function()return '* * * * * /vendor/job\n# BEGIN ORBIT SCHEDULES\n0 3 * * * old-orbit-job\n# END ORBIT SCHEDULES\n' end
M.write=function(path,value)assert(path=='/tmp/orbit-crontab.new');content=value end
M.exec=function(command)commands[#commands+1]=command;return true end
local remove=os.remove;os.remove=function()return true end
M.sync_cron({{enabled=true,minute=5,hour=4,days={1,2},id=string.rep('a',32)},{enabled=false,minute=1,hour=2,days={0},id=string.rep('b',32)}})
os.remove=remove
assert(content:find('* * * * * /vendor/job',1,true))
assert(not content:find('old-orbit-job',1,true))
assert(content:find('5 4 * * 1,2 /usr/bin/lua /etc/owner-control/studio/scheduled.lua '..string.rep('a',32),1,true))
assert(not content:find(string.rep('b',32),1,true))
assert(commands[1]=='crontab /tmp/orbit-crontab.new')
print('PASS scheduler preserves vendor jobs, replaces owner jobs and omits disabled actions')
local id=string.rep('c',32)
M.get_schedules=function()return {{id=id,enabled=true,action='restart-dns'}} end
M.maintenance=function()return false end
M.apply_pending=function()return true end
local actual_dofile,actual_arg=dofile,arg
dofile=function(path)if path=='/etc/owner-control/studio/admin-lib.lua' then return M end;return actual_dofile(path) end
arg={id};commands={}
actual_dofile('owner-studio/scheduled.lua')
assert(#commands==1 and not commands[1]:find('/etc/init.d/dnsmasq',1,true))
M.apply_pending=function()return false end;commands={}
actual_dofile('owner-studio/scheduled.lua')
assert(#commands==2 and commands[2]:find('/etc/init.d/dnsmasq restart',1,true))
dofile=actual_dofile;arg=actual_arg
print('PASS scheduled actions wait out configuration confirmation and dispatch only when idle')

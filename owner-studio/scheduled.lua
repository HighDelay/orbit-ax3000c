local M=dofile('/etc/owner-control/studio/admin-lib.lua')
if arg[1]=='--sync' then M.sync_cron(M.get_schedules());return end
if not arg[1] or #arg[1]~=32 or not arg[1]:match('^[0-9a-f]+$') then return end
for _,s in ipairs(M.get_schedules()) do
 if s.id==arg[1] and s.enabled and M.actions[s.action] then
  if M.maintenance() or M.apply_pending() then M.exec("logger -t orbit 'Scheduled action skipped during owner maintenance or configuration confirmation'");return end
  M.exec('logger -t orbit '..M.quote('Scheduled action: '..s.action))
  M.exec(M.actions[s.action]..' </dev/null >/tmp/orbit-scheduled-action.log 2>&1')
  return
 end
end

local M=dofile('/etc/owner-control/studio/admin-lib.lua')
if arg[1] and arg[1]:match('^[0-9a-f%-]+$') then M.close_ssh(arg[1]) end

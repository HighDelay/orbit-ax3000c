# Agent handoff

This is a live router dashboard project. Read `CLAUDE.md` and `HANDOFF.md` before working. The current dashboard is already deployed at `http://192.168.1.81/owner/`; preserve its working behavior and the stock dashboard.

Key rules:

1. Use `permanent/root_ssh.py` for root access. Do not use simultaneous SSH sessions or leave Dropbear enabled.
2. Treat Wi-Fi, LAN, firewall, mesh, guest, reboot and firmware operations as real device changes. Review drafts and preserve automatic rollback.
3. Never auto-confirm a UCI apply. Keep the recovery banner and session state if a reply is ambiguous.
4. Do not enable schedules or the isolated guest network during build/installation tests.
5. Keep ISP-management restrictions intact unless the user explicitly requests restoration.
6. Do not flash firmware or use the CH341A without a board-specific image, complete flash backup and explicit user direction.
7. Never commit device credentials; pass them through `AX3000C_ADMIN_PASSWORD`. Keep backups, raw router dumps and provider credentials outside Git; keep credentials out of public output and screenshots.

Run the existing checks before changing behavior:

```sh
node owner-studio/check-core.mjs
lua owner-studio/check-scheduler.lua
node --check owner-studio/app.mjs
for f in owner-studio/*.lua; do luac -p "$f"; done
```

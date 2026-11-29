# Claude Code instructions

This directory is the working handoff for the FPT AP-AX3000C v1 investigation and the deployed Orbit owner dashboard. Read [HANDOFF.md](HANDOFF.md) before changing anything. Do not restart the investigation from scratch or replace the deployed dashboard with a mock.

## Live device

- Dashboard: `http://192.168.1.81/owner/`
- Stock dashboard: `http://192.168.1.81/`
- Stock diagnostics: `http://192.168.1.81/#/status/diagnostics`
- Address: `192.168.1.81`
- Model: FPT `AP-AX3000C v1`
- Board: Qualcomm `IPQ5018/AP-MP03.3`
- Firmware: FPT `0.11.5`, vendor OpenWrt `19.07-SNAPSHOT`, kernel `5.4.164`
- Computer: any machine on the same LAN

Credentials are not stored in this repository. The helpers read the router's admin password from the `AX3000C_ADMIN_PASSWORD` environment variable. On the investigated unit the root password matched the admin password; set it accordingly for root SSH.

- Web admin: username `admin`
- Root SSH: username `root`

Never commit device credentials. Keep credentials out of public issues, commit messages, screenshots, browser evidence and normal final summaries. Private configuration archives, raw router dumps and provider credentials remain excluded from Git.

## Current deployed state

Orbit is persistently installed under `/etc/owner-control/studio/` and copied into the volatile `/www/owner/` tree during boot. The deployed UI is the built `owner-studio/build/app.js`, `core.js`, `transaction.js`, `icons.js`, `index.html`, and `style.css` (Orbit 1.3, deployed 29 November 2026).

The UI uses a dark charcoal theme with light pink accents and a light-mode toggle. Dense pages are split into tabs; Overview stays one dashboard. Orbit also covers every stock-dashboard feature that applies in bridge mode (see HANDOFF.md, stock-dashboard parity); router-mode features are shown read-only. It has these pages:

- Overview: real traffic counter deltas, CPU/memory, uptime, temperatures, radios and clients.
- Wi-Fi & mesh: nearby-network scan with channel load, SSIDs, passwords, channels, supported bandwidth, milli-dBm transmit power, beacon/DTIM, client limits, visibility, isolation, roaming, steering and supported Qualcomm mesh settings.
- Guest & extra SSIDs: the original extra SSIDs are identified as shared-LAN networks; an optional isolated local guest bridge is prepared as a review draft and has not been activated.
- Clients: wired devices from the topology service, active SSIDs, signal, negotiated RX/TX rates, bytes, duration and roaming capabilities.
- Network & DNS: management address, AP resolver, IPv6 management, MTU, bridge controls, interfaces and routes.
- Firewall: read existing rules and draft owner rules; protected system and ISP rules are not casually editable.
- Diagnostics: built-in speed test, interface link events, valid temperature sensors/history, traffic, restart/firmware history, bounded logs/processes and fixed ping/DNS checks.
- Administration: device details, per-service ISP management switches (all off), hostname/time, runtime service controls, temporary SSH, backups and reviewed schedules.

Settings are staged in UCI only after the user applies a reviewed draft. Apply uses `uci.apply {rollback:true, timeout:90}`. The browser never confirms automatically. The confirmation banner survives reloads; Undo calls rollback and then clears restored session deltas. The router-owned timer handles a lost browser connection.

No owner schedules are enabled. TCP 22 is closed by default. There is no active temporary SSH window or configuration confirmation at handoff. The main network, wireless, mesh, firewall, system, Dropbear and ISP-restriction state matches the final baseline.

## ISP management state

The persistent owner-control change disabled and guarded:

- TR-069/easycwmp provisioning and firmware download
- FPT cloud agent
- bulk statistics reporting
- remote support GUI
- auxiliary TR-069 clients
- USP/obuspa
- rtty remote terminal
- Dropbear SSH autostart
- the provisioning-only UPnP helper and its cron mapping

The local admin account, root password, stored SSH keys, LAN, Wi-Fi, mesh and firewall policy were preserved. Do not restore the original ISP-management files unless the user explicitly asks for that outcome. The user asked for owner switches to turn these services on or off at will (Administration page, backend action `isp_service`); never turn one on yourself.

## Safe router access

Use the helper for root filesystem work; do not start simultaneous root sessions:

```sh
export AX3000C_ADMIN_PASSWORD='<router admin password>'
python3 -u permanent/root_ssh.py --script-file /absolute/path/to/script.sh --output /absolute/path/to/output.private.txt
```

The helper temporarily permits this computer’s IPv4 address, starts SSH, runs one bounded command/script, stops SSH, and verifies the saved firewall and Dropbear configuration. A plain `ssh root@192.168.1.81` should remain blocked outside a maintenance window.

Use the dashboard’s Administration page for the fixed-purpose timed SSH, service, schedule and backup operations. Do not add arbitrary command or path parameters to the CGI backend.

## Build and deployment

The source is in `owner-studio/`:

```sh
node --check owner-studio/app.mjs
node --check owner-studio/core.mjs
node --check owner-studio/transaction.mjs
for f in owner-studio/*.lua; do luac -p "$f"; done
node owner-studio/check-core.mjs
lua owner-studio/check-scheduler.lua
python3 owner-studio/build.py
```

`build.py` creates `owner-studio/build/`, the payload and `owner-studio/install.sh`. Built web files and the standalone payload archive are ignored; regenerate them after cloning. The generated installer is included for the current deployment and updates an existing owner-control installation. The previous app-only wording update and pre-cleanup copies are local history, excluded from this repository; rebuild from the current sources for future deployments.

The browser checks import Playwright from a local REA npm cache and use `/usr/bin/chromium`. Adjust the import to an installed `playwright-core` when moving to another computer. `verify-final.py` also needs private baseline/backup files retained in the original workspace; those are intentionally excluded. See `HANDOFF.md` for test prerequisites and device quirks.

Before any deployment, make a private configuration backup and check that the router reports no active SSH or pending UCI confirmation. Do not make network, Wi-Fi or guest changes merely to test the installer.

## Recovery

Dashboard-only rollback, preserving the disabled ISP management state:

```sh
python3 permanent/root_ssh.py --command 'sh /etc/owner-control/studio-rollback.sh'
```

That removes Orbit’s web/backend assets and schedules and restores the prior owner diagnostics from `/etc/orbit-dashboard-before.tar.gz`.

The older restore path has a different purpose and restores the original ISP management setup:

```sh
python3 permanent/restore_original.py --reboot
```

Do not use that older path as a dashboard rollback.

## Verification already completed

- `owner-studio/check-core.mjs`: validation, guest planning and transaction tests passed.
- `owner-studio/check-scheduler.lua`: vendor cron preservation and schedule dispatch tests passed.
- `owner-studio/check-browser.mjs`: 24 checks passed for Orbit 1.3 (desktop/mobile, dark/light, settings, diagnostics, backup, typed reset lock, router features, blocking guard, capture/support tools, sign-in, no errors).
- `owner-studio/check-live.py`: authentication, injection rejection, schedules, timed SSH, independent expiry and configuration restoration passed.
- `owner-studio/check-apply.mjs`: explicit keep, undo, reload recovery and router-owned 90-second rollback passed.
- `owner-studio/verify-final.py`: 63/63 final deployment, service, backup and configuration checks passed.
- `studio-copy-cleanup-verification.json`: latest wording cleanup passed four live browser checks with no uncaught errors.

`REPO-SHA256SUMS` contains hashes for the curated repository files. Private backups and raw router outputs have `.private` names or mode `600`; do not publish them.

## Firmware and restart context

The device’s retained restart records are mostly `DGASP`/dying-gasp classifications, pointing more toward power interruption, adapter/DC-jack/regulator trouble or an unrecorded hardware reset than a confirmed thermal shutdown. Valid temperatures were roughly 79–85 °C; the invalid `wifi2` sensor is excluded. There is no established kernel panic, OOM or thermal-shutdown cause.

Automatic firmware updates were confirmed historically through easycwmp: the device recorded `0.10.2 → 0.11.5` on 26 August 2026 with an `UPGRADE` reboot record. The FPT agent also has its own signed update/command path. Those services are now disabled persistently.

No community OpenWrt image has been validated for this exact board. The flash is a 1.8 V SPI NAND part; do not attach a CH341A at 3.3 V or 5 V. Preserve boot, ART/calibration, configuration and both firmware partitions before any future flash experiment. Resolve the power instability first.

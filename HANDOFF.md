# Orbit / AX3000C handoff

This handoff is for continuing the local investigation and maintenance of an FPT AP-AX3000C v1. The current live UI is Orbit, a standalone owner dashboard built without external dependencies. This repository contains the active sources and helpers; raw evidence, backups, screenshots and obsolete installers remain in the original workspace outside Git.

## Access

Credentials are not stored here. Export the router's admin password as `AX3000C_ADMIN_PASSWORD` for the helpers and tests:

| Use | Address | Username | Password |
| --- | --- | --- | --- |
| Web admin | `http://192.168.1.81/` | `admin` | `$AX3000C_ADMIN_PASSWORD` |
| Orbit | `http://192.168.1.81/owner/` | `admin` | `$AX3000C_ADMIN_PASSWORD` |
| Root SSH, temporary only | `192.168.1.81:22` | `root` | root password (matched the admin password on the investigated unit) |

SSH is blocked and Dropbear is disabled by default. Use `permanent/root_ssh.py`, which temporarily permits the current computer and restores the firewall and Dropbear settings when it finishes. The dashboard’s timed SSH uses a separate fixed-purpose backend and closes after 80 seconds.

## Hardware and firmware

- FPT AP-AX3000C v1
- Qualcomm IPQ5018 / AP-MP03.3
- FPT firmware `0.11.5`
- Vendor OpenWrt `19.07-SNAPSHOT`
- Kernel `5.4.164`
- 256 MiB GigaDevice SPI NAND family, identified as a 1.8 V part
- Current AP address `192.168.1.81`
- Investigation computer on the same LAN

The board is acting as a CAP/access point. Main LAN DHCP is disabled. LAN is a bridge with the upstream gateway supplying client addressing. Both radios and Ethernet carriers were up at the last verification.

## Live URLs

- Orbit owner dashboard: `http://192.168.1.81/owner/`
- Stock vendor dashboard: `http://192.168.1.81/`
- Existing stock diagnostics: `http://192.168.1.81/#/status/diagnostics`

The stock dashboard remains intact. The stock diagnostics page links to Orbit.

## Orbit features

Orbit is persistently copied from `/etc/owner-control/studio/` to the RAM-backed `/www/owner/` at boot. It provides:

- live interface counter graphs and CPU/memory/uptime cards
- six valid temperature sensors and selectable temperature history
- client signal, negotiated RX/TX PHY rates, bytes, duration and roaming capabilities
- 2.4/5 GHz SSID and password controls
- channels filtered against firmware restrictions
- vendor bandwidth values (`HT20`, `HT40`, `HT80`, `HT160`)
- transmit power conversion from displayed dBm to the driver’s milli-dBm UCI value (`20 dBm` becomes `2000`)
- beacon interval, DTIM, client limit, hidden SSID, client isolation, 802.11r/k, steering, WPS, WMM and beamforming controls
- Qualcomm mesh status, steering, load-balancing, topology and channel coordination options
- network management address, DNS, IPv6 management, MTU, STP and multicast controls
- read-only interfaces/routes plus owner firewall rule drafts
- bounded system/kernel/process logs and fixed ping/DNS diagnostics
- runtime DNS/time/log/mesh service controls
- temporary root SSH with source restriction and independent expiry
- configuration backups
- validated schedule storage with vendor cron preservation
- dark/light mode and mobile navigation
- Orbit 1.1 redesign (29 November 2026): inline SVG icon set (`icons.mjs`) instead of Unicode glyphs, grouped Monitor/Configure/Maintain navigation, plainer copy, firmware shown as `FPT 0.11.5` (the board reports `OpenWrt 19.07-SNAPSHOT` as its distribution; Orbit and the stock diagnostics page no longer display it)
- nearby-network scan per band (`iwinfo scan`) with channel load bars and a 2.4 GHz 1/6/11 suggestion that only adds a draft change
- wired devices and client IPs from `network topology`; Ethernet link speed, tracked connections, device details, RAM storage
- built-in Ookla speed test (`speedtest start/running/history`; `res` is 1 while running, 0 when done); it briefly pauses repacd and restores it
- interface link up/down history (`data_repo.interface.link getHistory`, granted in `acl.json`)
- owner switches for each ISP management service (Administration → ISP remote management); see below
- tabbed pages: Clients (Wi-Fi · Wired), Network (Settings · Ports & interfaces · Routes), Firewall (Rules · New rule), Diagnostics (Health · Speed test · Restarts & events · Logs & checks), Administration (Device · Maintenance · ISP access · Services · Schedules); Overview stays a single dashboard. The selected tab is kept per page in `sessionStorage` (`orbit_tabs`), and `check-browser.mjs` selects tabs before using their controls
- stock-dashboard parity (29 November 2026): every stock page was mapped from the vendor bundle (`/js/app.*.js` maps views to chunks; most pages call `data_repo.weboui.*_get/_set`). Orbit now also covers:
  - Wi-Fi advanced options as reviewed UCI drafts: `rts`, `amsdu`, `blockdfslist` (radio), `mu_mimo`, `he_dl_ofdma`, `he_ul_ofdma`, `uapsd` (primary VAPs), `wireless.qcawifi.twt_enable`
  - EasyMesh role/band/backhaul (`network.wireless.easymesh get`), Ethernet loop detection and CRC (`data_repo.weboui lanstatus`)
  - static routes (`aei-route` / `aei-route6`, `{index, Network, Netmask|Prefix, Gateway}`); applied immediately by the firmware, no UCI rollback
  - read-only router-mode features (port forwarding, DMZ, UPnP, DDNS, parental control, website filter, DHCP reservations, ALG, remote web); they do nothing in `op-mode` bridge, and the stock UI blocks several of them in bridge mode
  - speed-test schedule (`data_repo.weboui speedtest_get/_set`, which also writes a cron line), log level and remote syslog (`system.@system[0].conloglevel/log_remote/log_ip/log_port/log_proto`)
  - stock reboot and Wi-Fi timers (`aeiRebootTimer`, `aeiWiFiTimer` UCI). `/etc/init.d/aei-wifiTimer` turns both radios on at StartTime and off at EndTime (5 GHz off also cuts mesh backhaul); while disabled it forces both radios on
  - admin password (`oui.ui crypt` then `data_repo.weboui loginpwd_set`, the stock flow; verified with a fresh login, which becomes Orbit's session). Not exercised live
  - root password via backend `root_password` (BusyBox `passwd`, stdin only); exercised live with the unchanged password
  - backup restore (`cgi-upload` to `/tmp/backup.tar.gz`, `oui.system backup_restore`), manual firmware (`/tmp/firmware.bin`, `rpc-sys upgrade_test/upgrade_start {keep}`), factory reset (`rpc-sys factory`, typed RESET). None exercised live
  - private packet capture (backend `capture_*`: fixed interfaces, ≤5000 packets, ≤120 s, `/tmp/orbit-capture.pcap`, deleted after download; the stock capture writes into public `/www`)
  - support bundle (backend `support_bundle`): fixed commands, UCI secrets and JSON key/password fields redacted
  - ping6, traceroute and traceroute6 through the backend (HTTP ubus gives up after about 15 s)
- the vendor `rpcd` logs every web login with `password=` and the stored hash in `ptrname=`; `owner-log-reader.cgi` and the support bundle redact both. The raw `logread` on the device still contains them
- Orbit 1.3 (29 November 2026; the version is `ORBIT_VERSION` in `app.mjs`):
  - per-device blocking: `macfilter 'deny'` + `maclist` on every client-facing `wifi-iface` (mode `ap`, not `cfg0c3579`/MapBSSType 64), staged as a reviewed draft with the 90-second rollback; the device of the browser (backend `status.client` → ARP/topology MAC) cannot be blocked. A pre-existing allow list disables the feature
  - device nicknames (backend `names_get`/`names_set`, `/etc/owner-control/studio-names.json`, at most 128)
  - restart and power-loss summary (24 h / 7 d / 30 d, restarts per day; NTP_Unsynchronized records excluded)
  - show/copy of the current Wi-Fi password on the Networks tab (copy falls back to a selection on plain HTTP)
  - the firmware web upgrade only accepts AEI-signed images (`upgrade_test` stderr: `NOT AEI signed image`)
- boot-time SSH repair: rpcd's rollback apply writes to flash and keeps the undo copy in RAM, so a power cut inside a timed SSH window (Orbit or `root_ssh.py`) would leave its exceptions saved. `boot.sh` now removes the marker IPv6 rules (`Orbit maintenance: reject IPv6 SSH`, `Owner-Maintenance-SSH-IPv6`) and the `Reject-LAN-SSH` `src_ip`, re-enables the two WAN SSH rules (their baseline) and sets Dropbear `enable=0`. It is skipped whenever `/var/run/rpcd/snapshot-files` is non-empty, so it never touches a live window (verified during installs)
- review fixes in 1.3: stale backend lock recovery (>120 s), capture timer cancelled after tcpdump exits and snap length 1600, diagnostics no longer hold the reply for the full timer, chunked raw downloads, `passwd` exit status recorded, ISP flag checks before writing with revert on failure, support bundle without the wireless status dump or process arguments and with credential-looking log lines dropped, rollback keeps the redacting log reader, installer verifies the stock diagnostics view and log reader, forms and file pickers survive refreshes, confirmation banner recovers from a dead session, Enter confirms typed dialogs, buttons never submit forms by accident, firmware-default transmit power can be applied

The stock extra SSIDs originally used the main `lan` network. Orbit labels this and can prepare an isolated local guest bridge with DHCP/DNS, private-network blocking, IPv6 forwarding denial and NAT. The guest plan is only a draft and has never been activated or client-tested. It does not distribute a guest VLAN across other mesh nodes.

## Persistent ISP restrictions

These were made persistent and survived a controlled reboot:

- TR-069/easycwmp provisioning and firmware downloads disabled
- FPT cloud agent disabled
- bulk statistics disabled
- remote GUI/support disabled
- auxiliary TR-069 clients disabled
- USP/obuspa disabled
- rtty disabled
- Dropbear autostart disabled
- provisioning UPnP helper/cron guarded or removed
- provider/support RPC entries removed while the local admin remains

The owner can now switch each of these on or off from Orbit's Administration page. The backend action `isp_service` accepts only the allowlisted services in `admin-lib.lua` (`M.isp`); it sets the original UCI flags (`easycwmp` local/periodic/heartbeat, `fpt_agent.global.enabled`, `bulkdata` enable/statistics), runs `/etc/init.d/<service> enable|disable` and starts or stops it. Dropbear is excluded and stays behind timed SSH. Provider support RPC accounts are not restored by these switches. All services remain off at the 1.1 handoff; only the "off" path was exercised live.

The original network, wireless, mesh, firewall, root password and stored SSH keys were preserved. The `restore_original.py` path intentionally restores ISP management; it is not the Orbit dashboard rollback.

## Important source files

| Path | Purpose |
| --- | --- |
| `owner-studio/app.mjs` | Orbit application source |
| `owner-studio/core.mjs` | validation, RPC helpers, charts and draft model |
| `owner-studio/icons.mjs` | SVG icon set and brand mark |
| `owner-studio/transaction.mjs` | reviewed UCI apply/rollback and guest-plan logic |
| `owner-studio/style.css` | dark/light pink UI |
| `owner-studio/admin.lua` | authenticated fixed-purpose CGI backend |
| `owner-studio/admin-lib.lua` | timed SSH, scheduler and backend helpers |
| `owner-studio/scheduled.lua` | allowlisted cron action dispatcher |
| `owner-studio/expiry.lua` / `ssh-expire.sh` | independent SSH expiry |
| `owner-studio/build.py` | produces built files, payload and full installer |
| `owner-studio/build/` | generated web assets; rebuild after cloning |
| `owner-studio/install.sh` | complete persistent installer generated by build.py |
| `permanent/boot.sh` | base owner-control boot template; build.py adds the Orbit installer |
| `permanent/root_ssh.py` | temporary root access helper |
| `owner-studio/final-root-check.sh` | on-device persistence/audit checks |
| `ORBIT.md` | user-facing dashboard guide |
| `REPO-SHA256SUMS` | curated repository file hashes |

## Build and deploy

Run local syntax and logic checks first:

```sh
node --check owner-studio/app.mjs
node --check owner-studio/core.mjs
node --check owner-studio/transaction.mjs
for f in owner-studio/*.lua; do luac -p "$f"; done
node owner-studio/check-core.mjs
lua owner-studio/check-scheduler.lua
```

Rebuild the full payload with:

```sh
python3 owner-studio/build.py
```

Before a live install, check that the dashboard reports no active SSH window or pending UCI confirmation, save a private configuration backup, and do not change user Wi-Fi settings just to test the installer. The generated full installer can be run through the root helper:

```sh
export AX3000C_ADMIN_PASSWORD='<router admin password>'
python3 -u permanent/root_ssh.py \
  --script-file "$PWD/owner-studio/install.sh" \
  --output "$PWD/studio-install-$(date +%Y%m%d-%H%M%S).private.txt"
```

The latest cleanup removed unnecessary explanatory UI text and changed only the deployed `app.js`. It is reflected in the current source and included installer. The backend and scheduler bytes were checked unchanged. Pre-cleanup copies and the one-off update script stay in the original workspace and are excluded from Git.

## Firmware quirks and test prerequisites

- `/etc` is persistent; `/www` and much of the root filesystem use a RAM-backed overlay. Update `/etc/owner-control/studio/` as well as any live web copy.
- The root helper serializes temporary access around a 90-second UCI rollback window. Its SSH subprocess has a 65-second timeout. Use `--script-file` for larger scripts, keep sessions sequential and choose a new `--output` path each time.
- Do not make intended persistent firewall/Dropbear changes inside the root helper: its rollback restores both saved configurations.
- UCI rollback restores saved files but puts the edited delta back into the originating session. Orbit explicitly reverts those staged deltas afterward. A fresh admin session is useful for comparing saved state.
- On-device Lua is 5.1. Successful ubus methods with no reply body can return `nil` without an error; `admin-lib.lua` handles this. The firmware CGI environment does not export custom HTTP headers; the backend checks JSON content, SID/admin permissions and Origin when supplied.
- `uci -P` with a custom staging directory was observed to report success without committing its staged values. Use the existing HTTP-session UCI transaction flow or reviewed atomic file replacements.
- Primary SSID edits also update the base64-encoded `repacd.MAPConfig` copies. Guest settings have an eight-field vendor override format. Preserve backhaul/monitor VAPs and existing regulatory/channel restrictions.
- `permanent/root_ssh.py` and the live checks import `temporary_test_client.py`; set `AX3000C_ADMIN_PASSWORD` before importing it. Its normal login is short-lived; long browser checks should create sessions with a longer timeout.
- A root-helper login ends other admin sessions on this firmware; sign in again (or create a new test SID) after using `permanent/root_ssh.py`.
- Browser scripts import `playwright-core` (install it with `npm install playwright-core`) and launch `/usr/bin/chromium`; change `executablePath` in the scripts if your Chromium lives elsewhere.
- `check-browser.mjs` needs `AX3000C_TEST_SID` and `AX3000C_ADMIN_PASSWORD`; `check-apply.mjs` needs separate `AX3000C_TEST_SID` and `AX3000C_VERIFY_SID`. The apply test performs real temporary system-marker writes and restores them. `check-live.py` opens temporary SSH and exercises schedules. Run live mutation checks sequentially.
- `verify-final.py` requires local private baselines and backups, including `studio-live-before.private.json` and `studio-before-config-backup.tar.gz`, and writes a new private archive. These are not in Git. The local Node/Lua logic checks run without device access or private data.

## Recovery

For a dashboard-only rollback that preserves the ISP restrictions:

```sh
export AX3000C_ADMIN_PASSWORD='<router admin password>'
python3 permanent/root_ssh.py \
  --command 'sh /etc/owner-control/studio-rollback.sh'
```

For the older full restoration that deliberately restores original ISP management:

```sh
python3 permanent/restore_original.py --reboot
```

Do not use the second command as a dashboard rollback.

## Verification evidence

The completed checks include:

- 24 browser scenarios across desktop/mobile and dark/light themes (Orbit 1.3)
- 7 live timed-SSH/security checks
- 5 explicit UCI apply/confirm/undo/expiry checks
- 63 final deployment, persistence, backup and configuration checks
- 4 latest copy-cleanup browser checks, with no uncaught errors

Important evidence files:

- `studio-final-verification.json`
- `studio-browser-results.json`
- `studio-live-results.json`
- `studio-apply-results.json`
- `studio-copy-cleanup-verification.json`
- `studio-final-root-audit.private.txt`
- `owner-studio/build-manifest.json`
- `REPO-SHA256SUMS`

At the final audit: six valid temperature sensors were present, TCP 22 was closed, no owner schedules were enabled, no configuration confirmation was pending, main DHCP remained disabled, all protected ISP services were disabled/not running, and wireless/network/firewall/Dropbear/system values matched the baseline.

## Restart and firmware history

The restart history is mostly `DGASP`/dying-gasp classifications. This points toward power interruption, adapter/DC jack/regulator trouble or an unrecorded hardware reset. It does not prove which component failed. Valid temperatures were around 79–85 °C; `wifi2` reports an invalid huge integer and is excluded. No explicit kernel panic, OOM kill or thermal shutdown was established.

Automatic updates were confirmed before the ISP restrictions were made persistent:

- easycwmp had a firmware download path that placed the image at `/tmp/downloadfile` and invoked `/sbin/sysupgrade`
- recorded upgrade: `0.10.2 → 0.11.5` on 26 August 2026, with an `UPGRADE` reboot record
- FPT’s signed management agent also had remote command and self-update paths

The update services are currently disabled.

## OpenWrt/CH341A status

No community OpenWrt image has been validated or flashed for this exact board. A public discussion mentions an experimental original AX3000C port, while the public `openwrt-wf810df` repository targets a different AX3000CV2/WF-810DF and must not be treated as interchangeable.

The identified flash is 1.8 V SPI NAND. Preserve boot, ART/calibration, configuration and both firmware partitions before any future flash experiment. A CH341A setup must use the correct voltage, NAND page/ECC/OOB and bad-block handling. Resolve the suspected power problem before writing flash.

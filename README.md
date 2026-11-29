# Orbit for the FPT AP-AX3000C

> Unofficial project, not affiliated with or endorsed by FPT Telecom. It was built and tested on a single AP-AX3000C v1 running FPT firmware `0.11.5`. It changes how the device is managed (including disabling ISP remote management), so read this page and keep a configuration backup before using it. Use at your own risk.

Orbit is a self-hosted owner dashboard for the FPT AP-AX3000C v1 (Qualcomm IPQ5018, vendor OpenWrt 19.07 firmware). It runs entirely on the access point, has no external dependencies, and replaces day-to-day use of the stock web UI while leaving the stock UI in place.

The investigation that led to it — why the unit kept restarting, how FPT can push firmware and run remote commands, and what a community OpenWrt install would involve — is in [REPORT.md](REPORT.md).

## Features

| Page | What it does |
| --- | --- |
| Overview | Live port traffic, CPU temperature and load, memory, uptime, radios, temperatures and the strongest clients |
| Clients | Wi-Fi and wired devices with signal, link rates and traffic; device nicknames; block or unblock devices |
| Diagnostics | Chip temperatures and history, port counters, speed test (manual and scheduled), private packet capture, restart and power-loss summary, link events, logs, ping/traceroute (IPv4/IPv6), DNS lookup, redacted support bundle |
| Wi-Fi & mesh | SSIDs and passwords, channels, width, transmit power, beacon/DTIM, OFDMA, MU-MIMO, U-APSD, A-MSDU, TWT, DFS, roaming and steering, guest network draft, Qualcomm mesh settings, nearby-network scan with a channel suggestion |
| Network & DNS | Management address, resolver, bridge options, Ethernet ports with loop/CRC status, static routes, read-only router-mode features |
| Firewall | Existing rules and your own rules; system and ISP rules are protected |
| Administration | Device details, timed root SSH, admin/root passwords, backup/restore, manual firmware install, factory reset, ISP service switches, services, schedules and the stock reboot/Wi-Fi timers |

Dark and light themes, phone layout, and keyboard-accessible controls are included.

### How changes are applied

Settings collect in a draft. **Review changes** shows every difference with passwords masked. **Apply** uses the router's own `uci apply` with a 90-second rollback: reconnect if needed and press **Keep changes**, or the router restores the previous configuration by itself. Closing the browser leaves the router's timer in charge, so a change that cuts you off undoes itself. Device blocking refuses to block the device you are browsing from.

A few vendor features save immediately, as they do in the stock UI: static routes, the speed-test schedule, passwords, and the firmware/restore/reset actions (which ask for typed confirmation).

### ISP remote management

The base installation disables, persistently: TR-069 (easycwmp) provisioning and firmware download, the FPT cloud agent (remote commands and self-update), bulk statistics reporting, the remote support GUI, auxiliary TR-069 clients, USP (obuspa), the rtty remote terminal, Dropbear autostart, and a provisioning-only UPnP helper. LAN, Wi-Fi, mesh and firewall settings are kept. **Administration → ISP access** can turn each service back on or off.

The firmware's own web upgrade only accepts AEI-signed images, so community firmware cannot be installed through it.

## Repository layout

| Path | Contents |
| --- | --- |
| `owner-studio/` | Orbit web app (`app.mjs`, `core.mjs`, `transaction.mjs`, `icons.mjs`, `index.html`, `style.css`), the fixed-purpose CGI backend (`admin.lua`, `admin-lib.lua`, `scheduled.lua`, `expiry.lua`, `ssh-expire.sh`), the build script and the tests |
| `permanent/` | Owner-control boot hook, stock-dashboard diagnostics page, log reader, cron guard, root SSH helper and the restore tool |
| `temporary_test_client.py`, `router_read_session.py`, `router-askpass.sh` | Small RPC/SSH helpers used by the scripts |

## Status and requirements

This is a reference implementation from one device, not a turnkey installer. `owner-studio/install.sh` upgrades an existing owner-control installation under `/etc/owner-control/` (created during the original investigation). That base installer is not published because it embeds the unit's original configuration files. Adapting it to another unit means recreating `/etc/owner-control/` (`installed` marker, `boot.sh`, `owner-control.init`, `rc.local` hook, original-file archive) by hand.

The scripts read the router's admin password from the environment and never store it:

```sh
export AX3000C_ADMIN_PASSWORD='<router admin password>'
```

They assume the access point is at `192.168.1.81`; change the address in the scripts if yours differs. On the tested unit the root password matched the admin password.

## Build, check and deploy

```sh
node --check owner-studio/app.mjs
for f in owner-studio/*.lua; do luac -p "$f"; done
node owner-studio/check-core.mjs        # offline logic tests
lua owner-studio/check-scheduler.lua    # offline scheduler tests
python3 owner-studio/build.py           # writes owner-studio/build/ and owner-studio/install.sh
```

Before deploying, download a configuration backup and make sure no SSH window or settings confirmation is active. Then run the installer through the root helper, which opens SSH for this computer only, runs one script, closes SSH and verifies that the firewall and Dropbear settings were restored:

```sh
python3 -u permanent/root_ssh.py \
  --script-file "$PWD/owner-studio/install.sh" \
  --output "$PWD/install-$(date +%Y%m%d-%H%M%S).private.txt"
```

Live browser checks need `npm install playwright-core`, Chromium at `/usr/bin/chromium`, and a fresh admin session id in `AX3000C_TEST_SID` (`check-browser.mjs`; `check-apply.mjs` also needs `AX3000C_VERIFY_SID`). `check-live.py` exercises authentication, input rejection, schedules and a real timed SSH window. Run live checks one at a time: a root-helper login ends other admin sessions on this firmware.

## Recovery

Remove Orbit but keep ISP management disabled:

```sh
python3 permanent/root_ssh.py --command 'sh /etc/owner-control/studio-rollback.sh'
```

Restore the original ISP management setup and restart (this deliberately turns FPT management back on):

```sh
python3 permanent/restore_original.py --reboot
```

## Device notes

- `/etc` is persistent; `/www` and most of the root filesystem are RAM-backed. Orbit lives in `/etc/owner-control/studio/` and is copied into `/www/owner/` at boot.
- `uci apply` with rollback writes to flash and keeps the undo copy in RAM. A power loss during a timed SSH window would keep its SSH exceptions, so the boot hook repairs them (only when no rollback window is live).
- The vendor `rpcd` logs every web login with the password in plain text. Orbit's log views and support bundle redact it; the raw device log does not.
- On-device Lua is 5.1. Successful ubus calls with no reply body can return `nil`. The CGI environment does not expose custom HTTP headers.
- Primary SSID edits must also update the base64 copies in `repacd.MAPConfig`; extra SSIDs use an eight-field vendor override. Leave the mesh backhaul and monitor interfaces alone.
- Transmit power is stored in milli-dBm (`20 dBm` → `2000`); beacon edits update both `bintval` and `beacon_int`.
- `uci -P` with a custom staging directory reports success without committing; use the session UCI flow.
- The flash is a 1.8 V SPI NAND (GigaDevice `GD5F2GM7`). Never connect a CH341A at 3.3 V or 5 V, and back up boot, ART/calibration, configuration and both firmware partitions before any flash experiment.

## License

MIT. See [LICENSE](LICENSE).

# Orbit for the FPT AP-AX3000C

> Unofficial project, not affiliated with or endorsed by FPT Telecom. It was built on a single AP-AX3000C v1 running FPT firmware `0.11.5`. It changes how the device is managed (by default it turns off FPT's remote management), so read this page first. Use at your own risk.

Orbit is a self-hosted owner dashboard for the FPT AP-AX3000C v1 (Qualcomm IPQ5018, vendor OpenWrt 19.07 firmware). It runs entirely on the access point, needs no cloud account, and sits next to the stock web UI, which keeps working.

## Features

| Page | What it does |
| --- | --- |
| Overview | Live port traffic, CPU temperature and load, memory, uptime, radios with channel airtime, temperatures and the strongest clients |
| Clients | Wake-on-LAN for sleeping computers; Wi-Fi and wired devices with signal, link rates and traffic; active connections per device; device nicknames; block or unblock devices |
| Diagnostics | Speed test from your own phones and computers (iperf3 server on the access point), chip temperatures and history, port counters, traffic history for up to 30 days from the firmware's own (normally unused) recorder, speed test (manual and scheduled), private packet capture, restart and power-loss summary, link events, logs, ping/traceroute (IPv4/IPv6), DNS lookup, redacted support bundle |
| Wi-Fi & mesh | SSIDs and passwords, security mode (WPA2, WPA2/WPA3, WPA3, open), one network for both bands or separate 2.4/5 GHz names, channels, width, transmit power, beacon/DTIM, OFDMA, MU-MIMO, U-APSD, A-MSDU, TWT, DFS, roaming and steering, guest network, Qualcomm mesh settings, per-channel load from the firmware's background scan, nearby-network scan with a channel suggestion |
| Network & DNS | DNS ad blocking (OISD Small/Big, AdGuard DNS filter, HaGeZi or StevenBlack lists with optional Vietnamese (hostsVN, ABPVN) and smart-TV/phone tracker add-ons, plus statistics showing lookups, blocked share, top blocked domains and which devices use it, kept in memory, daily/weekly/manual updates, allowlist; point your main router's DNS at the access point to use it), management address, resolver, bridge options, Ethernet ports with loop/CRC status, static routes, router-mode features (see below) |
| Firewall | Existing rules and your own rules; system and ISP rules are protected |
| Administration | Tailscale remote access (see below), clear histories (speed tests, recorded traffic, logs, restart and firmware records, crash dumps), device details, timed root SSH, admin/root passwords, backup/restore, manual firmware install, factory reset, ISP service switches, services, schedules and the stock reboot/Wi-Fi timers |

**Router-mode features (untested).** Port forwarding, DMZ, UPnP, protocol helpers (ALG), parental control, website filtering, DHCP reservations and Dynamic DNS have editors under **Network & DNS → Router features**. They stay locked while the access point runs in bridge mode (the usual setup behind another router) and unlock when the stock dashboard switches it to router mode (PPPoE, DHCP or static WAN). They use the same firmware calls as the stock pages, checked against the firmware's own code, but have not been tested on a unit running in router mode. Most save immediately, without the rollback below.

**Tailscale.** Administration → Remote access downloads the official Tailscale build for this access point from pkgs.tailscale.com. It checks the archive against the published checksum and runs Tailscale from memory, because the settings flash is too small. Once you sign in, the access point's pages are reachable from your tailnet. Optionally, the home network can be shared through a reviewed firewall change, after which you approve the route in the Tailscale admin console.
- **Memory:** it needs about 70 MB of RAM.
- **Restarts:** after a restart it downloads the installed version again (about 37 MB), only if **Start at boot** is on.
- **Exit node:** not available, because the firmware cannot translate IPv6.

Settings collect in a draft that you review before applying. Applying uses the router's own 90-second rollback: if a change cuts you off and you cannot press **Keep changes**, the router restores the previous settings by itself.

## Install

You need a computer (Windows, macOS or Linux) on the same network as the access point, its address, and its admin password (the one you use for the stock web page).

### 1. Install Python and Paramiko

- **Windows:** install Python 3 from [python.org](https://www.python.org/downloads/) and tick **Add python.exe to PATH** during setup. Then open **PowerShell** and run:

  ```powershell
  py -m pip install paramiko
  ```

- **macOS / Linux:** Python 3 is usually installed already. In a terminal run:

  ```sh
  python3 -m pip install --user paramiko
  ```

  (On distributions that block system-wide pip, use a virtual environment: `python3 -m venv ~/orbit-venv && ~/orbit-venv/bin/pip install paramiko`, then run the installer with `~/orbit-venv/bin/python`.)

### 2. Download Orbit

Click **Code → Download ZIP** on GitHub and extract it, or run `git clone https://github.com/HighDelay/orbit-ax3000c.git`. Open PowerShell or a terminal **in that folder**.

### 3. Find the access point's address

It is the address you type in the browser to open the stock FPT page. If you do not know it, look for a device named `AP-AX3000C-…` in your main router's list of connected devices.

### 4. Check, then install

Windows (PowerShell):

```powershell
py installer\orbit-installer.py check
py installer\orbit-installer.py install
```

macOS / Linux:

```sh
python3 installer/orbit-installer.py check
python3 installer/orbit-installer.py install
```

The installer asks for the access point's address and the admin password (the password is not shown while you type). To skip the questions, set them first: `$env:AX3000C_HOST="192.168.1.20"` and `$env:AX3000C_ADMIN_PASSWORD="..."` in PowerShell, or `export AX3000C_HOST=192.168.1.20` and `export AX3000C_ADMIN_PASSWORD='...'` on macOS/Linux. Replace `192.168.1.20` with your access point's address.

`check` changes nothing; it confirms the model, firmware, Wi-Fi layout and free space. `install` asks you to type `YES` before it starts and takes under a minute.

### 5. Open Orbit

Go to `http://<access-point-address>/owner/` and sign in with the admin account. The stock dashboard stays at `http://<access-point-address>/`.

## What the installer does

1. Signs in with the admin password and opens a short root SSH window: the router's own LAN SSH block gets an exception for **your computer only**, IPv6 SSH is rejected, and the change is applied with the router's rollback timer.
2. Saves the unit's original files on the device itself (`/etc/owner-control/original-files.tar.gz`), so uninstalling restores that unit's own settings.
3. Installs Orbit and a small boot hook in the persistent `/etc` area.
4. By default, turns off FPT remote management: TR-069 provisioning and firmware download, the FPT cloud agent (remote commands and self-update), statistics reporting, remote support GUI, the extra TR-069 clients, USP, the rtty remote terminal, SSH autostart, the provider support logins (`assist`, `wizard`) and a provisioning-only UPnP helper. Add `--keep-isp-management` to leave all of that alone. You can switch each service back on later in **Administration → ISP access**.
5. Closes the SSH window and checks that the firewall and SSH settings are exactly as before.

LAN, Wi-Fi, mesh and firewall settings are not changed. The root password is assumed to equal the admin password; if it does not, the installer asks for it (or set `AX3000C_ROOT_PASSWORD`). On first contact the installer remembers the router's SSH key in `~/.orbit-ax3000c/known_hosts` and refuses to continue if it later changes.

The installer refuses other models, firmware versions other than `0.11.5` (override with `--force-untested-firmware` at your own risk), units without the expected Wi-Fi layout, and units with less than 1 MB free in `/etc`.

## Check status, update or uninstall

```sh
python3 installer/orbit-installer.py status              # no SSH; shows Orbit and ISP service state
python3 installer/orbit-installer.py install             # also updates an existing installation
python3 installer/orbit-installer.py uninstall --dry-run # lists what would be restored
python3 installer/orbit-installer.py uninstall --reboot  # restores the saved originals and restarts
```

(On Windows use `py installer\orbit-installer.py …`.) Uninstalling turns FPT remote management back on after the restart.

## Testing status

- Installing and updating were run end to end on the author's unit (firmware `0.11.5`), which already had an earlier version installed. No configuration outside the intended files changed.
- The fresh-install and uninstall paths are covered by off-device tests (`python3 installer/test_setup.py`) that run the setup script against a simulated router built from a stock unit's files, including a full install → uninstall round trip that restores every file byte for byte. They have not yet been run on a second physical unit. Reports are welcome.
- The installer was written to run on Windows, macOS and Linux; it was exercised on Linux.

Keep a configuration backup (stock UI: **System → Backup / Upgrade**) before installing.

## Repository layout

| Path | Contents |
| --- | --- |
| `installer/` | `orbit-installer.py` (runs on your computer), `setup.sh` (runs on the access point) and its off-device tests |
| `owner-studio/` | Orbit web app (`app.mjs`, `core.mjs`, `transaction.mjs`, `icons.mjs`, `index.html`, `style.css`), the fixed-purpose CGI backend (`admin.lua`, `admin-lib.lua`, `scheduled.lua`, `expiry.lua`, `ssh-expire.sh`), `build.py` and the tests |
| `permanent/` | Boot hook, stock-dashboard diagnostics page, log reader, cron guard and `root_ssh.py` |
| `temporary_test_client.py`, `router_read_session.py`, `router-askpass.sh` | RPC/SSH helpers used by `root_ssh.py` and the live tests |

## Development

```sh
node owner-studio/check-core.mjs        # offline logic tests
# node owner-studio/check-router-mode.mjs  (live: simulated router mode, every save intercepted)
lua owner-studio/check-scheduler.lua    # offline scheduler tests
python3 installer/test_setup.py         # off-device installer tests (POSIX shell needed)
python3 owner-studio/build.py           # builds owner-studio/build/ and the payload
```

Live checks talk to a real access point and need `AX3000C_HOST`, `AX3000C_ADMIN_PASSWORD`, `npm install playwright-core`, Chromium at `/usr/bin/chromium`, and a fresh admin session id in `AX3000C_TEST_SID` (`check-browser.mjs`; `check-apply.mjs` also needs `AX3000C_VERIFY_SID`). `check-live.py` exercises authentication, input rejection, schedules and a real timed SSH window. Run live checks one at a time: a root login ends other admin sessions on this firmware. `permanent/root_ssh.py --command '...'` runs one root command through the same kind of SSH window (Linux/macOS, system `ssh`).

## Device notes

- `/etc` is persistent; `/www` and most of the root filesystem are RAM-backed. Orbit lives in `/etc/owner-control/studio/` and is copied into `/www/owner/` at boot.
- `uci apply` with rollback writes to flash and keeps the undo copy in RAM. A power loss during an SSH window would keep its SSH exceptions, so the boot hook repairs them (only when no rollback window is live).
- The vendor `rpcd` logs every web login with the password in plain text. Orbit's log views and support bundle redact it; the raw device log does not.
- The firmware's own web upgrade accepts only AEI-signed images, so community firmware cannot be installed through it.
- On-device Lua is 5.1. Successful ubus calls with no reply body can return `nil`. The CGI environment does not expose custom HTTP headers.
- Primary SSID edits must also update the base64 copies in `repacd.MAPConfig`; extra SSIDs use an eight-field vendor override. Leave the mesh backhaul and monitor interfaces alone.
- Transmit power is stored in milli-dBm (`20 dBm` → `2000`); beacon edits update both `bintval` and `beacon_int`.
- The flash is a 1.8 V SPI NAND (GigaDevice `GD5F2GM7`). Never connect a CH341A at 3.3 V or 5 V, and back up boot, ART/calibration, configuration and both firmware partitions before any flash experiment.

## License

MIT. See [LICENSE](LICENSE).

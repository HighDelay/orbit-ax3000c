# Orbit owner dashboard

Open **http://192.168.1.81/owner/** and sign in with the existing `admin` account. Orbit runs on the access point and uses a charcoal theme with light pink accents, a light-mode toggle, and a layout for phones. The stock dashboard remains at **http://192.168.1.81/**. Its Router Diagnostics page also links to Orbit.

| Page | Controls and information |
| --- | --- |
| Overview | Live interface traffic, CPU activity, memory, uptime, temperatures, radios and clients. |
| Wi-Fi & mesh | Per-band SSID/password, radio channels, supported bandwidth and transmit power, DTIM, beacon interval, client limits, visibility, isolation, roaming and steering; vendor mesh discovery/channel/optimization options. |
| Guest & extra SSIDs | Edit the stock extra SSIDs; prepare a separate local guest bridge, address pool, IPv4 NAT and firewall policy. |
| Connected devices | Active client SSIDs, signal, negotiated RX/TX rates, connection duration, byte counters and roaming capabilities. |
| Network & DNS | DHCP/static management address, AP DNS, IPv6 management, MTU, bridge STP/multicast settings, live interfaces and routes. |
| Firewall | Inspect existing policies; create, enable, disable or remove owner rules. Existing system and ISP restriction rules are protected from casual editing. |
| Diagnostics | Six valid chip temperatures, firmware temperature history, interface traffic, bounded system/kernel/process views, ping/DNS checks, clearer restart and firmware history. |
| Administration | Hostname/time settings, runtime service controls, temporary root SSH, private configuration downloads and reviewed schedules for reboot, radios or service restarts. |

Settings collect in a browser draft. **Review changes** displays the differences and hides passwords. **Apply** starts the router’s 90-second rollback window. Reconnect if necessary and press **Keep changes** to retain the settings, or **Undo now** to restore them. Closing the page leaves the router’s timer in charge. The confirmation banner survives reloads. A static management-IP change provides a reconnect button that transfers the recovery session to the new address and immediately removes the transfer fragment from browser history.

This firmware puts reverted edits back into the admin session’s staging area. Orbit also discards those restored deltas after an undo or expired window so the next edit begins cleanly. Existing staged edits and concurrent maintenance windows block a new apply.

On this Qualcomm firmware, the power selector converts dBm into the milli-dBm value consumed by its `iw` command: 20 dBm is stored as `2000`. The review displays dBm. Beacon edits update the driver’s `bintval` field and the vendor `beacon_int` copy together.

Use **Administration → Open temporary SSH** for an 80-second root session on TCP 22. The temporary rules allow the browser’s LAN IPv4 address, disable the provider WAN SSH exceptions, and reject LAN IPv6 SSH. An independent on-device timer stops SSH and restores the firewall and SSH configuration. The username is `root`; the root password is the same numeric password supplied earlier for admin access. No password was changed or embedded in the new dashboard. **Close SSH now** ends the window early.

Schedules use the router’s local timezone, currently `ICT-7`. They run without an open browser and are saved under `/etc/owner-control/studio-schedules.json`. No owner schedules are enabled by this installation. Radio schedules change runtime state; saved radio settings return on reboot. Scheduled actions skip an active maintenance/configuration-confirmation window. The scheduler preserves existing vendor jobs outside its own marked block.

The stock extra SSIDs originally shared the main LAN. Orbit labels that explicitly. Its optional isolated guest draft creates a separate local IPv4 subnet, DHCP/DNS access, public-uplink forwarding and NAT; it rejects access to the AP, private/special-use IPv4 destinations and IPv6 forwarding. It marks those local SSIDs as unmanaged by the mesh and keeps the corresponding mesh template disabled to prevent a clone on the main LAN. The setup has **not been activated or traffic-tested with a guest client**. Verify guest Internet access and isolation before trusting it. It does not distribute a guest VLAN across other mesh nodes. A new password is required before enabling an extra SSID that still has a common factory password.

AP DNS controls the AP’s own resolver. The upstream gateway supplies normal main-LAN client addresses and DNS. The main DHCP server remains disabled. Traffic charts are actual interface counter deltas collected while Orbit is open; offload can bypass bridge counters, and link rates are PHY rates rather than speed-test results. Firmware temperature records supply the longer temperature history. Service status comes from procd; nonregistered services can show as unreported.

The firmware remains FPT `0.11.5`. This work does not identify the original intermittent-restart cause. Chip temperatures and firmware restart labels help investigate it; a power-loss classification alone does not establish a failed power adapter or an overheating fault.

Persistent web/backend sources are under `/etc/owner-control/studio/`. The existing owner-control startup hook copies them into the vendor’s volatile `/www` overlay and installs the mesh ACL. The init hook, late-boot fallback and configuration-export paths are retained. The new deployment was checked through that installer; no additional reboot was required for the UI work.

For a dashboard-only rollback, run this from the computer and enter the existing password when prompted:

```sh
python3 permanent/root_ssh.py \
  --command 'sh /etc/owner-control/studio-rollback.sh'
```

This restores the previous owner diagnostics from `/etc/orbit-dashboard-before.tar.gz` and removes Orbit’s web entry points and schedules. **It preserves the disabled ISP management configuration.** The older `/etc/owner-control/restore.sh` has a different purpose: it restores the original ISP management setup.

Private local recovery copies include `studio-before-config-backup.tar.gz` and the later browser/final configuration exports. They contain credentials and are stored with private permissions. Source and deployment hashes are in `owner-studio/build-manifest.json`. Verification evidence is kept locally outside the curated repository; `REPO-SHA256SUMS` covers the files intended for handoff.

The completed checks passed: 19 browser scenarios on desktop/mobile and dark/light themes; live independent SSH expiry and manual closure; explicit keep/undo, reload recovery and the router-owned 90-second rollback; input and scheduler checks; and 63 final deployment, backup, configuration and service-state checks. Main Wi-Fi/network/firewall/SSH/system values match their baseline. The saved ISP-management files also match the pre-install backup. The optional guest network was reviewed as a draft and remains unactivated. `REPO-SHA256SUMS` records the curated handoff artifacts.

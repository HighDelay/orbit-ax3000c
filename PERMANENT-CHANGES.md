# Persistent owner control and router diagnostics

The owner approved making the successful temporary test permanent. The changes are saved in the AP's persistent `/etc` overlay. One controlled reboot verified that the diagnostics return and the targeted ISP services remain stopped. The original AP firmware is still `0.11.5`.

Open <http://192.168.1.81/#/status/diagnostics>, or **Status → Router Diagnostics**. Use the existing admin account; log out and back in if an older browser session lacks the new permissions. The page includes temperature readings and history, uptime, CPU load and memory, Wi-Fi clients, Ethernet counters, management state, restart history, and firmware history. The bounded log and process views require an admin session.

## Saved restrictions

TR-069 provisioning/firmware upgrades, the FPT cloud agent, bulk statistics reporting, remote web support, auxiliary TR-069 clients, USP, remote terminal, and SSH autostart are disabled. The TR-069 enable/periodic/heartbeat settings, FPT agent enable flag, bulk reporting flags, and SSH enable flag are saved as disabled. Remote GUI remains disabled. The RPC login configuration contains the existing local admin account; the support and wizard entries were removed.

The provisioning-only UPnP loop was stopped. Its hotplug script now checks whether TR-069 is enabled before creating a mapping. The corresponding cron job is removed, and its firmware helper is guarded at startup. A six-second gateway UPnP query did not finish, so removal of any older gateway mapping was not established; the AP's provisioning listener and renewal helper are disabled.

Network, wireless, mesh, and firewall configuration were preserved. Root passwords and stored SSH keys were not changed by the installation. SSH is disabled by default, so dormant provider keys cannot be used against a running SSH daemon. Owner-initiated firmware updates are now the update path.

## Root SSH access

Verified after the controlled reboot:

- Address: `192.168.1.81`, TCP port `22` when temporarily enabled.
- Username: `root`.
- Password: the same numeric password originally supplied for web admin. It was verified with `uid=0(root)` after reboot; this document does not repeat it.

There was no new password or firmware exploit. Access used the existing root password, temporarily started Dropbear, and temporarily allowed this computer through the LAN SSH firewall rule.

For a root command from this computer:

```sh
python3 permanent/root_ssh.py --command 'uptime'
```

The helper prompts for the password. It temporarily enables SSH, allows this computer's IPv4 address, disables the provider WAN SSH exceptions, and blocks LAN IPv6 SSH during maintenance. It runs the command as root, stops SSH, and rolls the saved SSH and firewall configuration back. The access window has a 90-second automatic rollback; individual commands have a 65-second limit. It also accepts `--script-file` and an optional private `--output` path. A plain `ssh root@192.168.1.81` will remain blocked outside such a maintenance window.

## Persistence

`/etc/owner-control/` holds the dashboard components, startup script, exact originals, and restore script. `/etc/init.d/owner-control` installs the web assets, menu, and diagnostic ACL into the firmware's RAM-backed root during startup. Its S11 link and an existing `/etc/rc.local` late-boot fallback cover the vendor's persistent-overlay mount order. The late-boot fallback is necessary because `/etc` is mounted during the vendor boot sequence.

The original temporary test bind mounts were removed. The added paths are registered in `/etc/sysupgrade.conf`, and the configuration export was checked to include the persistent assets, init script, startup link, and rollback archive.

Installation changed only five existing configuration files: `easycwmp`, `fpt_agent`, `bulkdata`, `dropbear`, and `rpcd`. Startup links, `rc.local`, `sysupgrade.conf`, and the provisioning-only hotplug helper were also changed. Dashboard sources and rollback files were added under `/etc/owner-control`. The vendor UCI client did not commit a private staging directory correctly, so the reviewed config files were installed atomically and verified afterward.

## Restore the original saved setup

Originals are retained both locally in `permanent-original-files.tar.gz` and on the AP in `/etc/owner-control/original-files.tar.gz`. The rollback restores only the targeted management configuration and startup links. It preserves the AP's network and wireless settings.

From this computer, to restore and restart:

```sh
python3 permanent/restore_original.py --reboot
```

The tool prompts for the admin password, opens SSH for the restore, and runs the on-device restore script. This deliberately restores ISP management and its original startup settings. The on-device restore command, when already root, is `sh /etc/owner-control/restore.sh`, followed by a restart.

## Evidence

All 18 final functional/configuration checks passed after the reboot. All 17 browser steps completed without page errors, including sensor selection, refresh, the log/process pages, and returning through the original home page. Both radios and both Ethernet carriers were up, and AP/gateway/Internet connectivity passed. The saved management flags and disabled startup entries matched the intended files after boot. The root maintenance helper was also exercised after reboot, confirmed `uid=0(root)`, and verified restoration of the complete firewall and SSH configuration.

- `permanent-install2.private.txt`: verified successful saved installation.
- `permanent-final-root-check.private.txt`: saved config checks and closure of maintenance SSH.
- `permanent-reboot-request.json`, `permanent-reboot-verified.json`: the single requested reboot and successful return.
- `permanent-root-after-reboot.private.txt`: verified root login and the new boot's startup marker.
- `permanent-config-backup.tar.gz`, `permanent-after-reboot-config-backup.tar.gz`: private exports, including credentials and rollback files.
- `permanent-verification.json`: saved state and functional checks after reboot.
- `permanent-dashboard-browser.json` and evidence bundle: browser validation after reboot.
- `permanent-dashboard-browser-summary.json`: final browser outcomes.
- `PERMANENT-SHA256SUMS`: artifact checksums for this change.

The earlier temporary-test report remains historical. These persistent changes supersede its power-cycle undo behavior: unplugging the AP now retains the restrictions and diagnostics. The original random-restart investigation remains separate; one successful controlled reboot does not establish the cause of intermittent resets.

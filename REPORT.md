# AX3000C investigation — 29 November 2026

The device reports repeated power-loss-type restarts. It also supports automatic firmware upgrades through FPT's remote management system. The latest recorded firmware upgrade predates the recent restart cluster by about three months.

Current state after the owner's approval: management restrictions and the extended diagnostics are now persistent and have survived one controlled reboot. See [PERMANENT-CHANGES.md](PERMANENT-CHANGES.md) for saved changes, root SSH access, recovery, and validation. This supersedes the temporary power-cycle undo behavior described below.

Subsequent owner-requested test: ISP management has been stopped for the current boot, and an extended diagnostics page has been added to the existing dashboard from RAM. Saved settings and autostart are preserved; unplugging and reconnecting power restores the original setup, including ISP management. See [TEMPORARY-TEST.md](TEMPORARY-TEST.md) for changes, recovery, and evidence.

## Device identified

- Address: `192.168.1.81`
- Reported model: `AP-AX3000C`, hardware version `1`
- Platform: Qualcomm IPQ5018 / AP-MP03.3, with the original AX3000C PHY configuration
- Installed firmware: FPT `0.11.5`, based on OpenWrt `19.07-SNAPSHOT`, kernel `5.4.164`
- Flash identified by the kernel: GigaDevice `GD5F2GM7REYIGR`, 256 MiB SPI NAND, 2 KiB pages, 128 KiB erase blocks
- Two firmware partitions: `rootfs_1` and `rootfs`, each 80 MiB
- Separate primary and backup ART calibration, boot configuration, boot environment, and configuration partitions

## Why it is restarting

`reboot-history.json` contains the device's last 20 retained reboot records:

- 19 are `DGASP` or `DGASP(NTP_Unsynchronized)`.
- One is `UPGRADE`, on 26 August 2026.
- The latest two are `DGASP` at `2026-11-28T23:26:06` and `2026-11-28T23:33:56`.
- All 11 retained records from 24–28 November are `DGASP`.
- The owner confirms the latest restarts happened without manually unplugging the device.

`DGASP` is the conventional dying-gasp / power-loss classification. This points toward interrupted power, a weak adapter, a loose DC connection, or an internal power problem. The label alone does not establish which component failed, and an unexpected hardware reset can require further diagnosis.

The reboot timer and Wi-Fi timer are disabled. The inspected current kernel log and retained pstore logs contain no explicit kernel panic, OOM kill, or thermal shutdown. These logs are bounded and their absence does not exclude an unrecorded crash. Several older timestamps are explicitly marked NTP-unsynchronized.

Valid temperature readings were about 79–85 °C. That is warm, but no thermal shutdown was established. The extra `wifi2` entry reports an unrealistic integer and is not a usable temperature reading.

The first practical test is a known-good adapter with the same output voltage, connector and polarity, and at least the device's required current rating. Use the device label to determine the rating. Check the plug and outlet, and keep the unit ventilated. If it still resets with known-good power, investigate the internal regulator, DC jack, and thermal behavior.

## Automatic updates: confirmed on this device

The configuration backup shows `easycwmp` enabled, with the ACS at `http://acs2.fpt.net/cpe/`. The running process and TR-069 status confirm the client is active; its last inspected ACS session succeeded.

The device's actual `/usr/share/easycwmp/functions/download` handles `1 Firmware Upgrade Image`. It moves the downloaded image to `/tmp/downloadfile` and invokes `/sbin/sysupgrade`. The copied `cwmp-download.sh` contains that branch around line 97. This is a firmware installation path callable by remote management, independent of the manual web upload form.

The hidden firmware history records successful upgrades, including:

| Recorded local time | Previous | Installed | Status |
| --- | --- | --- | --- |
| 26 Aug 2026 04:15:02 | 0.10.2 | 0.11.5 | Complete |
| 22 Apr 2026 03:28:24 | 0.7.2 | 0.10.2 | Complete |

The matching August reboot is explicitly `UPGRADE`. The November resets are classified differently. There is no evidence that a recent firmware update caused those resets. Upgrade history alone does not identify the human or server that initiated each historical update.

There is also a separate automatically downloaded FPT management agent:

- `/etc/init.d/fpt_agent` starts `/usr/fpt_agent/bin/fpt_agent-init`.
- The script downloads `http://cpemat.fpt.vn/v2/AX3000C/agent/stable` into RAM, verifies its signature and runs the agent.
- The current boot log records successful download, verification and extraction at about 23:34 on 28 November.
- The downloaded package's Ed25519 signature was independently verified against the device's `cpemat2.pub`.
- Its extracted binary exactly matches the binary running on the device.

Ghidra 12.2 through REA recovered the agent's MQTT handler and download/restart functions. It accepts remote command messages, can update its own executable and can update plugins. The agent's `UPDATE_FW` label refers to this agent replacement path; it must not by itself be interpreted as a full router firmware upgrade.

Native agent SHA-256: `8a02ab07293f7b6ebcfa1693cd99bc748096d72c5d3ed1f9d5dd71be22846d66`.

Selected REA evidence:

- `ev_fff398d2eb1bf68dcd784f8391c1620ecdd2f08fa8787aa098395705e3d44792`: MQTT dispatch, including remote commands and update handling, function `0x1a144`.
- `ev_2088fd21289e808c6b6df350c141643f618f7f6ea901b488863db926e3722d63`: agent archive download/extraction, function `0x14ef4`.
- `ev_03074b71c270cb326422759f99a5b6eecd40fe53bbf988376555571a1d70f475`: command execution through `popen`, function `0x147f8`.
- `ev_dbb1032f371b5ffd54ba8a9535bbef5173bc98ac632f1e16a7ab3c3429473490`: agent replacement through `execve`, function `0x149c0`.

The complete native evidence is in `rea-native-evidence.json`. Static decompilation establishes supported behavior, not proof that a particular remote command executed during a reset.

## OpenWrt and recovery

Root SSH access was successfully obtained with the existing password after temporarily allowing only the investigating computer through the LAN SSH blocking rule. The firewall rule was then restored and verified against its original configuration. This establishes a software access route for backups and a later controlled firmware installation.

The stock system is already a vendor OpenWrt SDK build. Replacing it with a community OpenWrt image still requires a board-specific image and installation procedure. A community report describes an experimental port for the original round AX3000C, with RTL8211F PHY support and board-specific calibration offsets:

https://voz.vn/t/openwrt-cho-fpt-ax3000cv2-voc.1206194/page-4

The principal public repository targets the different AX3000CV2 / WF-810DF:

https://github.com/michioxd/openwrt-wf810df

Do not treat its V2 image as interchangeable with this device. The original AX3000C image has not been downloaded, validated or boot-tested in this investigation. Before flashing, preserve the original boot, ART, configuration and firmware partitions, and establish recovery. A configuration archive is not a complete flash backup.

The kernel-identified `GD5F2GM7REYIG` family is a **1.8 V SPI NAND** part, not ordinary SPI NOR. Its specified supply range is 1.7–2.0 V. A CH341A setup needs appropriate voltage conversion, the correct physical connection, and software that supports this NAND's page, ECC/OOB and bad-block handling. Applying 3.3 V or 5 V directly is inappropriate for this part. Confirm the actual chip marking before attaching a programmer.

Manufacturer datasheet:

https://download.gigadevice.com/Datasheet/DS-00820-GD5F2GM7UE-Rev1.5.pdf

Resolve the suspected power instability before writing flash.

## Evidence and changes

Important local files:

- `reboot-history.json` and `firmware-history.json`: hidden persistent histories retrieved through root SSH.
- `temperature-snapshot.json`: sensor status at inspection.
- `root-inspection-private.txt`: original root inspection output, including partition layout and startup scripts.
- `config-backup.tar.gz`: configuration backup; contains credentials and SSH keys.
- `router-runtime-artifacts.tar.gz`: copied update scripts and retained pstore logs.
- `router-agent-identity.tar.gz`, `agent-verification.json`: running-agent identity and signature verification.
- `tech-support.en`: encrypted technical support export, preserved but not decrypted.
- `rea-native-evidence.json`: retained Ghidra/REA evidence.
- `router_read_session.py`: temporary SSH access helper; takes the password from `AX3000C_ADMIN_PASSWORD` and restores its firewall change.

The report contains no passwords. The containing directory is private to the local user; raw backups should remain private.

During the initial investigation, no firmware was flashed, no reboot was commanded, no passwords were changed, and automatic updates were left enabled. The temporary firewall exceptions were rolled back. Generating the configuration and technical support exports created temporary diagnostic files on the device. Native analysis used a separate REA process with the installed Ghidra, without changing the persistent Codex configuration. The later temporary management/diagnostics test is documented separately above and in `TEMPORARY-TEST.md`.

# FPT AX3000C / Orbit

> Unofficial project, not affiliated with or endorsed by FPT Telecom. It was built and tested on a single AP-AX3000C v1 running FPT firmware `0.11.5`. It changes how the device is managed (including disabling ISP remote management), so read the docs and keep a configuration backup before using it. Use at your own risk.

This repository contains the curated source and deployment materials for the Orbit owner dashboard on an FPT AP-AX3000C v1.

- Live dashboard: `http://192.168.1.81/owner/`
- Stock dashboard: `http://192.168.1.81/`
- Device: Qualcomm IPQ5018/AP-MP03.3, FPT firmware `0.11.5`

Read [HANDOFF.md](HANDOFF.md) for the current device state, required environment variables, deployment/recovery commands and test results. [CLAUDE.md](CLAUDE.md) and [AGENTS.md](AGENTS.md) are the agent handoff instructions.

The repository intentionally omits raw router dumps, configuration archives, provider credentials, password hashes, screenshots, and transient test output. The active Orbit installer and source are under `owner-studio/`; the temporary root helper is `permanent/root_ssh.py`.

From the repository root, build the web assets and installer with `python3 owner-studio/build.py`. The installer updates the existing `/etc/owner-control/` deployment on this AP. The original device setup and private recovery archives are retained separately in the investigation workspace.

Offline checks:

```sh
node owner-studio/check-core.mjs
lua owner-studio/check-scheduler.lua
```

Browser/live tests need LAN access, admin sessions and the prerequisites in [HANDOFF.md](HANDOFF.md).

## License

MIT. See [LICENSE](LICENSE).

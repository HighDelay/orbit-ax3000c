"""One controlled reboot to verify the owner's requested persistent changes."""
import json
import pathlib
import socket
import sys
import time

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import temporary_test_client as router

names = ["easycwmpd", "fpt_agent", "bulkdatad", "tr069_stund", "tr069_udp", "tr069_udpechoclient", "remotegui", "rtty", "obuspa", "dropbear"]
session = router.login()
before = router.call(session, "system", "info")
services = router.call(session, "service", "list")
assert not any(instance.get("running") for name in names for instance in services.get(name, {}).get("instances", {}).values())
startup = {item["name"]: item.get("enabled", False) for item in router.call(session, "oui.system", "init_list")["initscripts"]}
assert all(not startup[name] for name in names) and startup["owner-control"]
router.snapshot("permanent-before-reboot")
print("Pre-reboot checks passed. Requesting one controlled reboot.", flush=True)
record = {"uptime_before": before["uptime"], "requested_at_unix": time.time()}
try:
    router.call(session, "system", "reboot")
    record["request_acknowledged"] = True
except Exception as error:
    record["request_acknowledged"] = False
    record["request_result"] = type(error).__name__
router.private_write(ROOT / "permanent-reboot-request.json", json.dumps(record, indent=2).encode())
started = time.monotonic()
last_progress = started - 20
observations = []
while time.monotonic() - started < 240:
    try:
        current_session = router.login()
        info = router.call(current_session, "system", "info")
        if info["uptime"] >= before["uptime"]:
            raise RuntimeError("Waiting for the requested restart")
        asset = router.request(router.BASE + "/views/owner-diagnostics.js")
        if asset != (ROOT / "permanent/owner-diagnostics.js").read_bytes():
            raise RuntimeError("Waiting for the persistent diagnostics startup hook")
        active = router.call(current_session, "service", "list")
        running = [name for name in names if any(item.get("running") for item in active.get(name, {}).get("instances", {}).values())]
        if running:
            raise RuntimeError("Management services active after restart: " + ", ".join(running))
        radios = router.call(current_session, "network.wireless", "status")
        if not radios or not all(item.get("up") for item in radios.values()):
            raise RuntimeError("Waiting for both radios")
        temperatures = router.call(current_session, "data_repo.device_info.temperature", "getSensorStatus")
        valid = [item for item in temperatures.get("status", []) if isinstance(item.get("value"), (int, float)) and -40 <= item["value"] <= 150]
        if len(valid) < 6:
            raise RuntimeError("Waiting for the local sensor service")
        record.update({"uptime_after": info["uptime"], "elapsed_seconds": round(time.monotonic() - started, 2), "management_running": running, "valid_temperature_sensors": len(valid), "diagnostics_survived_reboot": True})
        router.private_write(ROOT / "permanent-reboot-verified.json", json.dumps(record, indent=2).encode())
        print("Reboot verified:", json.dumps(record), flush=True)
        break
    except Exception as error:
        observations.append({"elapsed": round(time.monotonic() - started, 1), "status": str(error)[:200]})
        if time.monotonic() - last_progress >= 15:
            print("Waiting for AP after reboot:", observations[-1], flush=True)
            last_progress = time.monotonic()
        time.sleep(4)
else:
    router.private_write(ROOT / "permanent-reboot-wait-log.json", json.dumps(observations, indent=2).encode())
    raise RuntimeError("Reboot verification exceeded four minutes; inspect the saved wait log before another action")

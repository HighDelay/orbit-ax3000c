"""Private local evidence collection for the reboot-reversible management test."""
import argparse
import concurrent.futures
import datetime
import json
import os
import sys
import pathlib
import subprocess
import urllib.parse
import urllib.request
HOST = os.environ.get("AX3000C_HOST") or sys.exit("Set AX3000C_HOST to the access point address, for example: export AX3000C_HOST=192.168.1.1")

ROOT = pathlib.Path(__file__).parent
BASE = f"http://{HOST}"
PASSWORD = os.environ["AX3000C_ADMIN_PASSWORD"]
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def request(url, data=None, content_type="application/json", timeout=15):
    req = urllib.request.Request(url, data=data, headers={"Content-Type": content_type})
    with OPENER.open(req, timeout=timeout) as response:
        return response.read()


def rpc(payload):
    return json.loads(request(BASE + "/ubus", json.dumps(payload).encode()))


def login():
    result = rpc({"jsonrpc": "2.0", "id": 1, "method": "call", "params": ["0" * 32, "session", "login", {"username": "admin", "password": PASSWORD, "timeout": 180}]})
    return result["result"][1]["ubus_rpc_session"]


def call(session, target, method, params=None):
    result = rpc({"jsonrpc": "2.0", "id": 2, "method": "call", "params": [session, target, method, params or {}]})
    status = result.get("result", [1])
    if status[0] != 0:
        raise RuntimeError(f"{target}.{method}: {result.get('error', status)}")
    return status[1] if len(status) > 1 else None


def private_write(path, contents):
    with path.open("xb") as output:
        os.chmod(path, 0o600)
        output.write(contents)


def snapshot(label, backup=False):
    session = login()
    if backup:
        archive = request(BASE + "/cgi-bin/cgi-backup", urllib.parse.urlencode({"sessionid": session}).encode(), "application/x-www-form-urlencoded", timeout=30)
        if not archive.startswith(b"\x1f\x8b"):
            raise RuntimeError("Configuration backup was not gzip; not saved")
        private_write(ROOT / (label + "-config-backup.tar.gz"), archive)
        print("Private pre-test backup saved:", len(archive), "bytes", flush=True)
    tasks = {
        "board": ("system", "board", {}),
        "info": ("system", "info", {}),
        "processes": ("oui.system", "process_list", {}),
        "startup": ("oui.system", "init_list", {}),
        "radios": ("network.wireless", "status", {}),
        "interfaces": ("network.interface", "dump", {}),
        "bridge": ("network.device", "status", {"name": "br-lan"}),
        "tr069": ("tr069", "status", {}),
        "firewall": ("uci", "get", {"config": "firewall"}),
        "temperature": ("data_repo.device_info.temperature", "getSensorStatus", {}),
    }
    results = {"time": datetime.datetime.now(datetime.timezone.utc).isoformat()}
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        pending = {pool.submit(call, session, *value): key for key, value in tasks.items()}
        for future in concurrent.futures.as_completed(pending):
            key = pending[future]
            try:
                results[key] = future.result()
            except Exception as error:
                results[key] = {"error": str(error)}
    private_write(ROOT / (label + ".json"), json.dumps(results, indent=2).encode())
    print(json.dumps({"snapshot": label, "results": {key: "error" if isinstance(value, dict) and "error" in value else "ok" for key, value in results.items() if key != "time"}, "uptime": results.get("info", {}).get("uptime")}), flush=True)


def shell(script, output):
    subprocess.run(["python3", "-u", str(ROOT / "router_read_session.py"), "--script-file", str(script), "--output", str(output)], env=os.environ.copy(), check=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["snapshot", "shell"])
    parser.add_argument("name")
    parser.add_argument("--backup", action="store_true")
    arguments = parser.parse_args()
    if arguments.action == "snapshot":
        snapshot(arguments.name, arguments.backup)
    else:
        shell(ROOT / arguments.name, ROOT / (arguments.name + ".private.txt"))

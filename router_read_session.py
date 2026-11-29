import argparse
import json
import os
import sys
import pathlib
import re
import socket
import subprocess
import time
import urllib.request
HOST = os.environ.get("AX3000C_HOST") or sys.exit("Set AX3000C_HOST to the access point address, for example: export AX3000C_HOST=192.168.1.1")


parser = argparse.ArgumentParser()
source = parser.add_mutually_exclusive_group(required=True)
source.add_argument("--command")
source.add_argument("--script-file", type=pathlib.Path)
parser.add_argument("--output", type=pathlib.Path, required=True)
arguments = parser.parse_args()
root = pathlib.Path(__file__).parent
password = os.environ["AX3000C_ADMIN_PASSWORD"]
opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def rpc(payload):
    request = urllib.request.Request(
        f"http://{HOST}/ubus",
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json"},
    )
    with opener.open(request, timeout=15) as response:
        return json.load(response)


def login():
    response = rpc(
        {
            "jsonrpc": "2.0",
            "id": 1,
            "method": "call",
            "params": [
                "0" * 32,
                "session",
                "login",
                {"username": "admin", "password": password, "timeout": 180},
            ],
        }
    )
    return response["result"][1]["ubus_rpc_session"]


session_id = login()


def call(target, method, parameters=None, session=None):
    response = rpc(
        {
            "jsonrpc": "2.0",
            "id": 2,
            "method": "call",
            "params": [session or session_id, target, method, parameters or {}],
        }
    )
    result = response.get("result", [1])
    if result[0] != 0:
        raise RuntimeError(f"{target}.{method}: {response.get('error', result)}")
    return result[1] if len(result) > 1 else None


configuration = call("uci", "get", {"config": "firewall"})["values"]
matches = [(name, value) for name, value in configuration.items() if value.get("name") == "Reject-LAN-SSH"]
if len(matches) != 1:
    raise RuntimeError("Expected exactly one LAN SSH rule")
section, original = matches[0]
if original.get("src_ip") or original.get("target") != "REJECT" or original.get("enabled") != "1":
    raise RuntimeError("Unexpected LAN SSH rule; no change applied")
route = subprocess.check_output(["ip", "route", "get", HOST], text=True)
source_address = re.search(r"\bsrc\s+(\S+)", route).group(1)
changed = False

try:
    call("uci", "set", {"config": "firewall", "section": section, "values": {"src_ip": ["!" + source_address]}})
    changed = True
    call("uci", "apply", {"rollback": True, "timeout": 90})
    ready = False
    for attempt in range(24):
        try:
            with socket.create_connection((HOST, 22), timeout=0.4):
                ready = True
                break
        except OSError:
            time.sleep(0.5)
    if not ready:
        raise RuntimeError("SSH did not become ready")
    environment = os.environ.copy()
    environment["SSH_ASKPASS"] = str(root / "router-askpass.sh")
    environment["SSH_ASKPASS_REQUIRE"] = "force"
    arguments.output.touch(mode=0o600, exist_ok=False)
    with arguments.output.open("wb") as output:
        process = subprocess.run(
            [
                "ssh", "-F", "/dev/null", "-o", "StrictHostKeyChecking=accept-new",
                "-o", "UserKnownHostsFile=" + str(root / "router-known-hosts"),
                "-o", "PubkeyAuthentication=no", "-o", "IdentityAgent=none",
                "-o", "NumberOfPasswordPrompts=1", "-o", "ConnectTimeout=6",
                "-o", "LogLevel=ERROR", "root@" + HOST, "sh -s" if arguments.script_file else arguments.command,
            ],
            env=environment,
            **({"input": arguments.script_file.read_bytes()} if arguments.script_file else {"stdin": subprocess.DEVNULL}),
            stdout=output,
            stderr=subprocess.PIPE,
            timeout=65,
            start_new_session=True,
        )
    print("SSH exit:", process.returncode, "saved bytes:", arguments.output.stat().st_size, flush=True)
    if process.stderr:
        print("SSH diagnostic:", process.stderr.decode("utf-8", "replace")[:1200], flush=True)
    if process.returncode:
        raise RuntimeError("SSH command did not complete successfully")
finally:
    if changed:
        call("uci", "rollback")
        fresh_session = login()
        restored = call("uci", "get", {"config": "firewall"}, session=fresh_session)["values"][section]
        print("Original firewall rule restored:", restored == original, flush=True)
        if restored != original:
            raise RuntimeError("Firewall rollback verification failed")

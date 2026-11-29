"""Temporary owner-only IPv4 SSH access; stops SSH and rolls settings back."""
import argparse
import getpass
import os
import pathlib
import re
import socket
import subprocess
import sys
import time

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
if "AX3000C_ADMIN_PASSWORD" not in os.environ:
    os.environ["AX3000C_ADMIN_PASSWORD"] = getpass.getpass("AP admin / root password: ")
import temporary_test_client as router
HOST = os.environ.get("AX3000C_HOST") or sys.exit("Set AX3000C_HOST to the access point address, for example: export AX3000C_HOST=192.168.1.1")

parser = argparse.ArgumentParser(description=__doc__)
source = parser.add_mutually_exclusive_group(required=True)
source.add_argument("--command")
source.add_argument("--script-file", type=pathlib.Path)
parser.add_argument("--output", type=pathlib.Path)
args = parser.parse_args()
if args.output and args.output.exists():
    raise RuntimeError("Output file already exists")
session = router.login()
call = lambda obj, method, values=None: router.call(session, obj, method, values)
firewall = call("uci", "get", {"config": "firewall"})["values"]
dropbear = call("uci", "get", {"config": "dropbear"})["values"]
lan_rules = [name for name, value in firewall.items() if value.get("name") == "Reject-LAN-SSH"]
ssh_sections = [name for name, value in dropbear.items() if value.get(".type") == "dropbear"]
if len(lan_rules) != 1 or len(ssh_sections) != 1:
    raise RuntimeError("Unexpected management configuration; no change applied")
if firewall[lan_rules[0]].get("src_ip") or firewall[lan_rules[0]].get("target") != "REJECT" or dropbear[ssh_sections[0]].get("enable") != "0":
    raise RuntimeError("Expected the saved owner-control restrictions; no change applied")
route = subprocess.check_output(["ip", "route", "get", HOST], text=True)
address = re.search(r"\bsrc\s+(\S+)", route).group(1)
changed = False
try:
    changed = True
    call("uci", "set", {"config": "firewall", "section": lan_rules[0], "values": {"src_ip": ["!" + address]}})
    for name, value in firewall.items():
        if value.get("name") in ["Allow-SSH-WAN-IPv4", "Allow-SSH-WAN-IPv6"]:
            call("uci", "set", {"config": "firewall", "section": name, "values": {"enabled": "0"}})
    call("uci", "add", {"config": "firewall", "type": "rule", "values": {"name": "Owner-Maintenance-SSH-IPv6", "src": "lan", "family": "ipv6", "proto": "tcp", "dest_port": "22", "target": "REJECT", "enabled": "1"}})
    call("uci", "set", {"config": "dropbear", "section": ssh_sections[0], "values": {"enable": "1"}})
    call("uci", "apply", {"rollback": True, "timeout": 90})
    call("oui.system", "init_action", {"name": "dropbear", "action": "start"})
    for attempt in range(30):
        try:
            with socket.create_connection((HOST, 22), timeout=0.4):
                break
        except OSError:
            time.sleep(0.5)
    else:
        raise RuntimeError("Owner SSH did not become reachable")
    environment = os.environ.copy()
    environment["SSH_ASKPASS"] = str(ROOT / "router-askpass.sh")
    environment["SSH_ASKPASS_REQUIRE"] = "force"
    result = subprocess.run([
        "ssh", "-F", "/dev/null", "-o", "StrictHostKeyChecking=accept-new", "-o", "UserKnownHostsFile=" + str(ROOT / "router-known-hosts"),
        "-o", "PubkeyAuthentication=no", "-o", "IdentityAgent=none", "-o", "NumberOfPasswordPrompts=1", "-o", "ConnectTimeout=6", "-o", "LogLevel=ERROR",
        "root@" + HOST, "sh -s" if args.script_file else args.command
    ], env=environment, **({"input": args.script_file.read_bytes()} if args.script_file else {"stdin": subprocess.DEVNULL}), stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=65, start_new_session=True)
    if args.output:
        router.private_write(args.output, result.stdout)
    else:
        sys.stdout.buffer.write(result.stdout)
    if result.stderr:
        sys.stderr.buffer.write(result.stderr)
    if result.returncode:
        raise RuntimeError("SSH command failed: " + str(result.returncode))
finally:
    if changed:
        try:
            call("oui.system", "init_action", {"name": "dropbear", "action": "stop"})
        finally:
            call("uci", "rollback")
        fresh = router.login()
        assert router.call(fresh, "uci", "get", {"config": "firewall"})["values"] == firewall
        assert router.call(fresh, "uci", "get", {"config": "dropbear"})["values"] == dropbear
        print("SSH stopped; saved firewall and SSH settings restored.", flush=True)

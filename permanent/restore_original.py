"""Owner-initiated recovery from the persistent management changes.

Usage: AX3000C_ADMIN_PASSWORD=... python3 restore_original.py [--reboot]
"""
import argparse
import getpass
import os
import pathlib
import subprocess
import sys
import time

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
if "AX3000C_ADMIN_PASSWORD" not in os.environ:
    os.environ["AX3000C_ADMIN_PASSWORD"] = getpass.getpass("AP admin password: ")
import temporary_test_client as router

parser = argparse.ArgumentParser()
parser.add_argument("--reboot", action="store_true", help="Restart after restoring the original saved configuration")
arguments = parser.parse_args()
session = router.login()
config = router.call(session, "uci", "get", {"config": "dropbear"})["values"]
sections = [name for name, value in config.items() if value.get(".type") == "dropbear"]
if len(sections) != 1:
    raise RuntimeError("Unexpected SSH configuration; no change applied")
original_enable = config[sections[0]].get("enable", "1")
restored = False
try:
    router.call(session, "uci", "set", {"config": "dropbear", "section": sections[0], "values": {"enable": "1"}})
    router.call(session, "uci", "apply", {"rollback": False})
    router.call(session, "oui.system", "init_action", {"name": "dropbear", "action": "start"})
    output = ROOT / ("owner-restore-" + time.strftime("%Y%m%d-%H%M%S") + ".private.txt")
    subprocess.run(["python3", "-u", str(ROOT / "router_read_session.py"), "--command", "sh /etc/owner-control/restore.sh", "--output", str(output)], env=os.environ.copy(), check=True)
    restored = True
finally:
    if not restored and original_enable == "0":
        recovery_session = router.login()
        router.call(recovery_session, "uci", "set", {"config": "dropbear", "section": sections[0], "values": {"enable": "0"}})
        router.call(recovery_session, "uci", "apply", {"rollback": False})
        router.call(recovery_session, "oui.system", "init_action", {"name": "dropbear", "action": "stop"})
print("Original saved management settings restored. Private log:", output)
if arguments.reboot:
    router.call(router.login(), "system", "reboot")
    print("Restart requested.")
else:
    print("Restart the AP to activate the original startup services.")

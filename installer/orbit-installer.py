#!/usr/bin/env python3
"""Install, check or remove Orbit on an FPT AP-AX3000C v1 from a computer on the same LAN.
Works on Windows, macOS and Linux with Python 3.8+ and Paramiko (pip install paramiko).

    python orbit-installer.py check
    python orbit-installer.py install
    python orbit-installer.py status
    python orbit-installer.py uninstall --dry-run

The access point address comes from --host, AX3000C_HOST or a prompt; the admin
password from AX3000C_ADMIN_PASSWORD or a hidden prompt.

Root work happens in a short SSH window: the router's LAN SSH reject rule gets
an exception for this computer only, IPv6 SSH is rejected, and the change is
applied with the router's own rollback timer. The window is rolled back when the
script finishes, and the saved firewall and SSH settings are verified unchanged.
The root password defaults to the admin password; set AX3000C_ROOT_PASSWORD if
yours differs.
"""
import argparse
import base64
import getpass
import hashlib
import io
import json
import os
import pathlib
import socket
import subprocess
import sys
import tarfile
import time
import urllib.request

HERE = pathlib.Path(__file__).resolve().parent
REPO = HERE.parent
MARKER = 'Owner-Maintenance-SSH-IPv6'
ISP_SERVICES = ['easycwmpd', 'fpt_agent', 'bulkdatad', 'tr069_stund', 'tr069_udp', 'tr069_udpechoclient', 'remotegui', 'rtty', 'obuspa', 'dropbear']
BASE_FILES = ['owner-logs.js', 'owner-diagnostics-menu.json', 'owner-diagnostics-acl.json', 'tr069-cron-guard.sh', 'owner-control.init']
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


class Router:
    def __init__(self, host, password):
        self.base = f'http://{host}'
        self.host = host
        self.password = password
        self.sid = None

    def _post(self, path, payload, timeout=20):
        req = urllib.request.Request(self.base + path, data=json.dumps(payload).encode(), headers={'Content-Type': 'application/json'})
        with OPENER.open(req, timeout=timeout) as response:
            return json.loads(response.read())

    def login(self):
        r = self._post('/ubus', {'jsonrpc': '2.0', 'id': 1, 'method': 'call', 'params': ['0' * 32, 'session', 'login', {'username': 'admin', 'password': self.password, 'timeout': 900}]})
        try:
            self.sid = r['result'][1]['ubus_rpc_session']
        except (KeyError, IndexError, TypeError):
            raise SystemExit('Admin login failed: check AX3000C_ADMIN_PASSWORD and --host.')
        return self.sid

    def call(self, obj, method, params=None, timeout=20):
        r = self._post('/ubus', {'jsonrpc': '2.0', 'id': 1, 'method': 'call', 'params': [self.sid, obj, method, params or {}]}, timeout)
        if 'error' in r:
            raise RuntimeError(f"{obj}.{method}: {r['error'].get('message')}")
        status = r['result'][0]
        if status != 0:
            raise RuntimeError(f'{obj}.{method}: status {status}')
        return r['result'][1] if len(r['result']) > 1 else {}

    def orbit_status(self):
        try:
            return self._post('/cgi-bin/orbit-admin', {'sid': self.sid, 'action': 'status'})
        except Exception:
            return None


def local_address(host):
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.connect((host, 80))
        return s.getsockname()[0]


def text_lf(body):
    # A Windows checkout can turn LF into CRLF, which breaks the router's shell.
    return body.replace(b'\r\n', b'\n')


def build_payload():
    subprocess.run([sys.executable, str(REPO / 'owner-studio/build.py')], check=True, stdout=subprocess.DEVNULL)
    studio = tarfile.open(REPO / 'owner-studio/payload.tar.gz')
    out = io.BytesIO()
    with tarfile.open(fileobj=out, mode='w:gz') as tar:
        def add(name, body, mode=0o600):
            item = tarfile.TarInfo(name)
            item.size = len(body)
            item.mode = mode
            tar.addfile(item, io.BytesIO(body))
        for member in studio.getmembers():
            if member.isfile():
                add('payload/' + member.name, text_lf(studio.extractfile(member).read()))
        for name in BASE_FILES:
            add('payload/' + name, text_lf((REPO / 'permanent' / name).read_bytes()))
        add('setup.sh', text_lf((HERE / 'setup.sh').read_bytes()), 0o700)
    return out.getvalue()


def remote_script(payload, mode, args):
    digest = hashlib.sha256(payload).hexdigest()
    quoted = ' '.join(args)
    return f'''set -eu
umask 077
W=/tmp/orbit-setup
rm -rf "$W"; mkdir -p "$W"
base64 -d > "$W/payload.tgz" <<'ORBIT_PAYLOAD'
{base64.b64encode(payload).decode()}
ORBIT_PAYLOAD
echo '{digest}  /tmp/orbit-setup/payload.tgz' | sha256sum -c - >/dev/null
tar xzf "$W/payload.tgz" -C "$W"
sh -n "$W/setup.sh"
for f in "$W"/payload/studio/*.lua; do ORBIT_LUA_FILE="$f" /usr/bin/lua -e 'assert(loadfile(os.getenv("ORBIT_LUA_FILE")))'; done
cd "$W"
if sh "$W/setup.sh" {mode} {quoted}; then rc=0; else rc=$?; fi
cd /; rm -rf "$W"
exit $rc
'''.encode()


def wait_for_port(host, port, seconds):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        try:
            with socket.create_connection((host, port), timeout=0.5):
                return True
        except OSError:
            time.sleep(0.5)
    return False


class TrustOnFirstUse:
    """Remember a new host key; a changed key later is refused by Paramiko."""
    def __init__(self, path):
        self.path = path

    def missing_host_key(self, client, hostname, key):
        client.get_host_keys().add(hostname, key.get_name(), key)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        client.save_host_keys(str(self.path))
        print(f'Remembered SSH host key for {hostname} ({key.get_name()} {key.get_fingerprint().hex()}).')


def run_as_root(host, script):
    import paramiko
    known = pathlib.Path.home() / '.orbit-ax3000c' / 'known_hosts'
    password = os.environ.get('AX3000C_ROOT_PASSWORD') or os.environ['AX3000C_ADMIN_PASSWORD']
    for attempt in range(2):
        client = paramiko.SSHClient()
        if known.exists():
            client.load_host_keys(str(known))
        client.set_missing_host_key_policy(TrustOnFirstUse(known))
        try:
            client.connect(host, username='root', password=password, look_for_keys=False, allow_agent=False, timeout=10, banner_timeout=20, auth_timeout=20)
            break
        except paramiko.BadHostKeyException:
            raise SystemExit(f'The SSH host key of {host} changed since the last run. If the router was reset or replaced, remove its line from {known}.')
        except paramiko.AuthenticationException:
            client.close()
            if attempt or not sys.stdin.isatty():
                raise SystemExit('Root login failed. Set AX3000C_ROOT_PASSWORD to the root password.')
            password = getpass.getpass('Root login failed with the admin password. Root password: ')
    try:
        stdin, stdout, _ = client.exec_command('sh -s', timeout=150)
        stdout.channel.set_combine_stderr(True)
        stdin.write(script)
        stdin.channel.shutdown_write()
        for line in iter(stdout.readline, ''):
            print(line, end='')
        return stdout.channel.recv_exit_status()
    finally:
        client.close()


def ssh_window(router, script):
    """Open a source-restricted SSH window, run one script as root, close it."""
    router.login()
    status = router.orbit_status()
    if status and (status.get('active') or status.get('configuration_pending')):
        raise SystemExit('An Orbit SSH window or settings confirmation is active. Finish it first.')
    changes = router.call('uci', 'changes')
    if any(v for v in (changes.get('changes') or {}).values()):
        raise SystemExit('This admin session has staged changes; resolve them in the dashboard first.')
    firewall = router.call('uci', 'get', {'config': 'firewall'})['values']
    dropbear = router.call('uci', 'get', {'config': 'dropbear'})['values']
    lan = [k for k, v in firewall.items() if v.get('name') == 'Reject-LAN-SSH']
    sshd = [k for k, v in dropbear.items() if v.get('.type') == 'dropbear']
    if len(lan) != 1 or len(sshd) != 1:
        raise SystemExit('Unexpected SSH or firewall layout; nothing was changed.')
    rule = firewall[lan[0]]
    if rule.get('target') != 'REJECT' or rule.get('src_ip') or rule.get('enabled') == '0':
        raise SystemExit('The LAN SSH reject rule is not in its expected state; nothing was changed.')
    if any(v.get('name') in (MARKER, 'Orbit maintenance: reject IPv6 SSH') for v in firewall.values()):
        raise SystemExit('A maintenance window rule is still present; wait for it to roll back or restart the router.')
    address = local_address(router.host)
    services = router.call('service', 'list', {'name': 'dropbear'})
    was_running = any(i.get('running') for i in (services.get('dropbear', {}).get('instances') or {}).values())
    staged = False
    started = False
    try:
        staged = True
        router.call('uci', 'set', {'config': 'firewall', 'section': lan[0], 'values': {'src_ip': ['!' + address]}})
        for k, v in firewall.items():
            if v.get('name') in ('Allow-SSH-WAN-IPv4', 'Allow-SSH-WAN-IPv6'):
                router.call('uci', 'set', {'config': 'firewall', 'section': k, 'values': {'enabled': '0'}})
        router.call('uci', 'add', {'config': 'firewall', 'type': 'rule', 'values': {'name': MARKER, 'src': 'lan', 'family': 'ipv6', 'proto': 'tcp', 'dest_port': '22', 'target': 'REJECT', 'enabled': '1'}})
        if dropbear[sshd[0]].get('enable') != '1':
            router.call('uci', 'set', {'config': 'dropbear', 'section': sshd[0], 'values': {'enable': '1'}})
        router.call('uci', 'apply', {'rollback': True, 'timeout': 180})
        if not was_running:
            router.call('oui.system', 'init_action', {'name': 'dropbear', 'action': 'start'})
            started = True
        if not wait_for_port(router.host, 22, 20):
            raise RuntimeError('SSH did not become reachable')
        return run_as_root(router.host, script)
    finally:
        if staged:
            try:
                if started:
                    router.call('oui.system', 'init_action', {'name': 'dropbear', 'action': 'stop'})
            except Exception as error:
                print(f'warning: could not stop SSH directly ({error}); the rollback still closes the window', file=sys.stderr)
            try:
                router.call('uci', 'rollback')
            except Exception as error:
                print(f'warning: rollback request failed ({error}); the router restores the window by itself within 180 s', file=sys.stderr)
            for config in ('firewall', 'dropbear'):
                try:
                    router.call('uci', 'revert', {'config': config})
                except Exception:
                    pass
            verify = Router(router.host, router.password)
            verify.login()
            if verify.call('uci', 'get', {'config': 'firewall'})['values'] != firewall:
                print('WARNING: the saved firewall differs from before the window; check it in the dashboard.', file=sys.stderr)
            elif verify.call('uci', 'get', {'config': 'dropbear'})['values'] != dropbear:
                print('WARNING: the saved SSH settings differ from before the window.', file=sys.stderr)
            else:
                print('SSH window closed; firewall and SSH settings restored exactly.')


def quick_status(router):
    router.login()
    board = router.call('system', 'board')
    print(f"model: {board.get('model_name')}  firmware: {board.get('release', {}).get('revision')}  host: {board.get('hostname')}")
    try:
        with OPENER.open(f'http://{router.host}/owner/', timeout=10) as r:
            print(f'Orbit: installed (HTTP {r.status})')
    except Exception:
        print('Orbit: not installed')
    scripts = {s['name']: s for s in router.call('oui.system', 'init_list').get('initscripts', [])}
    running = router.call('service', 'list')
    for name in ISP_SERVICES:
        if name in scripts:
            on = any(i.get('running') for i in (running.get(name, {}).get('instances') or {}).values())
            print(f"{name:22} autostart {'on ' if scripts[name].get('enabled') else 'off'}  {'running' if on else 'stopped'}")


def confirm(text):
    print(text)
    if input('Type YES to continue: ').strip() != 'YES':
        raise SystemExit('Cancelled; nothing was changed.')


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--host', default=os.environ.get('AX3000C_HOST'), help='access point address (or AX3000C_HOST)')
    parser.add_argument('--yes', action='store_true', help='do not ask for confirmation')
    sub = parser.add_subparsers(dest='command', required=True)
    sub.add_parser('check', help='run the on-device preflight checks (opens a short SSH window)')
    install = sub.add_parser('install', help='install or upgrade owner control and Orbit')
    install.add_argument('--keep-isp-management', action='store_true', help='leave FPT remote management services as they are')
    install.add_argument('--force-untested-firmware', action='store_true', help='allow a firmware version other than the tested one')
    sub.add_parser('status', help='show the installation state without opening SSH')
    uninstall = sub.add_parser('uninstall', help='remove Orbit and restore the saved original files')
    uninstall.add_argument('--dry-run', action='store_true', help='only list what would be restored or removed')
    uninstall.add_argument('--reboot', action='store_true', help='restart the access point afterwards')
    args = parser.parse_args()
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, 'reconfigure'):
            stream.reconfigure(errors='replace')
    if args.command != 'status':
        try:
            import paramiko  # noqa: F401
        except ImportError:
            raise SystemExit('Paramiko is required: run  python -m pip install paramiko')
    host = (args.host or input('Access point address (for example 192.168.1.1): ')).strip()
    try:
        socket.inet_aton(host)
    except OSError:
        parser.error(f'{host!r} is not an IPv4 address')
    args.host = host
    password = os.environ.get('AX3000C_ADMIN_PASSWORD') or getpass.getpass('Router admin password: ')
    os.environ['AX3000C_ADMIN_PASSWORD'] = password
    router = Router(args.host, password)

    if args.command == 'status':
        quick_status(router)
        return
    flags = []
    if args.command == 'install':
        flags += ['--keep-isp-management'] if args.keep_isp_management else []
        flags += ['--force-untested-firmware'] if args.force_untested_firmware else []
        if not args.yes:
            confirm('This installs owner control and Orbit on the access point.' + (
                '' if args.keep_isp_management else ' It also turns off FPT remote management (TR-069, cloud agent, statistics, remote support, rtty, USP), removes the provider support logins and disables SSH autostart.') +
                ' LAN, Wi-Fi, mesh and firewall settings are kept. The original files are saved on the device for uninstall.')
    if args.command == 'uninstall':
        flags += ['--dry-run'] if args.dry_run else []
        if not args.dry_run and not args.yes:
            confirm('This removes Orbit and owner control and restores the saved original files, which turns FPT remote management back on after a restart.')
    print('Building payload...')
    code = ssh_window(router, remote_script(build_payload(), args.command, flags))
    if code:
        raise SystemExit(f'On-device step failed (exit {code}); see the output above.')
    if args.command == 'install' and not args.keep_isp_management:
        print('Waiting for SSH to be disabled after the window...')
        time.sleep(25)
    if args.command == 'uninstall' and args.reboot and not args.dry_run:
        router.login()
        router.call('system', 'reboot')
        print('Restart requested.')
        return
    if args.command in ('install', 'uninstall'):
        quick_status(Router(args.host, password))


if __name__ == '__main__':
    main()

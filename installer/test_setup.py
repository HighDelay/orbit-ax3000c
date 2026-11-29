#!/usr/bin/env python3
"""Off-device tests for installer/setup.sh.

Builds a fake router filesystem (ORBIT_ROOT) with stub uci/ubus/jsonfilter/df/id
commands and init scripts, then checks preflight refusals, a fresh install, an
idempotent re-install, status, a dry-run uninstall and a full uninstall that must
restore every original file byte for byte. Needs a POSIX shell (Linux/macOS).
"""
import json, os, pathlib, shutil, subprocess, sys, tempfile, textwrap

HERE = pathlib.Path(__file__).resolve().parent
ISP = ['easycwmpd', 'fpt_agent', 'bulkdatad', 'tr069_stund', 'tr069_udp', 'tr069_udpechoclient', 'remotegui', 'rtty', 'obuspa', 'dropbear']
results = []

UCI_STUB = r'''#!/usr/bin/env python3
# Minimal file-backed uci: reads and writes $ORBIT_ROOT/etc/config/<name> directly.
import os, re, sys
root = os.environ['ORBIT_ROOT']
args = [a for a in sys.argv[1:] if a != '-q']
def load(name):
    path = os.path.join(root, 'etc/config', name); sections = []
    if not os.path.exists(path): return path, sections
    for line in open(path):
        m = re.match(r"\s*config\s+(\S+)(?:\s+'?([^'\s]+)'?)?", line)
        if m: sections.append({'.type': m.group(1), '.name': m.group(2), 'o': []}); continue
        m = re.match(r"\s*(option|list)\s+(\S+)\s+'(.*)'", line)
        if m and sections: sections[-1]['o'].append((m.group(1), m.group(2), m.group(3)))
    return path, sections
def save(path, sections):
    with open(path, 'w') as f:
        for s in sections:
            f.write(f"config {s['.type']}" + (f" '{s['.name']}'" if s['.name'] else '') + '\n')
            for kind, k, v in s['o']: f.write(f"\t{kind} {k} '{v}'\n")
            f.write('\n')
def find(sections, ref):
    m = re.match(r'@(\w[\w-]*)\[(-?\d+)\]$', ref)
    if m:
        typed = [s for s in sections if s['.type'] == m.group(1)]
        i = int(m.group(2)); return typed[i] if -len(typed) <= i < len(typed) else None
    return next((s for s in sections if s['.name'] == ref), None)
def ident(sections, s):
    if s['.name']: return s['.name']
    typed = [x for x in sections if x['.type'] == s['.type']]; return f"@{s['.type']}[{typed.index(s)}]"
cmd, rest = args[0], args[1:]
if cmd == 'commit': sys.exit(0)
if cmd == 'show':
    path, secs = load(rest[0])
    for s in secs:
        n = ident(secs, s); print(f"{rest[0]}.{n}={s['.type']}")
        for kind, k, v in s['o']: print(f"{rest[0]}.{n}.{k}='{v}'")
    sys.exit(0)
key = rest[0]; value = None
if cmd == 'set': key, value = key.split('=', 1)
parts = key.split('.'); path, secs = load(parts[0]); sec = find(secs, parts[1]) if len(parts) > 1 else None
if cmd == 'get':
    if not sec: sys.exit(1)
    if len(parts) == 2: print(sec['.type']); sys.exit(0)
    vals = [v for _, k, v in sec['o'] if k == parts[2]]
    if not vals: sys.exit(1)
    print(' '.join(vals)); sys.exit(0)
if cmd == 'set':
    if not sec: sys.exit(1)
    sec['o'] = [o for o in sec['o'] if o[1] != parts[2]] + [('option', parts[2], value)]; save(path, secs); sys.exit(0)
if cmd == 'delete':
    if not sec: sys.exit(1)
    if len(parts) == 2: secs.remove(sec)
    else: sec['o'] = [o for o in sec['o'] if o[1] != parts[2]]
    save(path, secs); sys.exit(0)
sys.exit(2)
'''

INIT_STUB = '''#!/bin/sh
# Stub init script: enable/disable/enabled manage rc.d links like rc.common.
name=$(basename "$0"); rc="$ORBIT_ROOT/etc/rc.d"
case "$1" in
  enable) ln -sf "../init.d/$name" "$rc/S{start}$name";;
  disable) rm -f "$rc"/S??"$name" "$rc"/K??"$name";;
  enabled) ls "$rc"/S??"$name" >/dev/null 2>&1;;
  start|stop|restart) echo "$1 $name" >> "$ORBIT_ROOT/tmp/service.log";;
esac
'''


def write(path, text, mode=0o644):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text); path.chmod(mode)


def make_root(base, firmware='0.11.5', model='AP-AX3000C', backhaul=True):
    root = base / 'root'; stubs = base / 'bin'
    for d in ['etc/config', 'etc/rc.d', 'etc/init.d', 'etc/hotplug.d/iface', 'tmp', 'www/cgi-bin', 'rom/lib/functions', 'lib/functions']:
        (root / d).mkdir(parents=True, exist_ok=True)
    cfg = root / 'etc/config'
    write(cfg / 'easycwmp', "config local\n\toption enable '1'\n\nconfig acs\n\toption periodic_enable '1'\n\toption heart_enable '1'\n\toption url 'http://acs.example/cpe/'\n\n")
    write(cfg / 'fpt_agent', "config fpt_agent 'global'\n\toption enabled '1'\n\n")
    write(cfg / 'bulkdata', "config local 'local'\n\toption bulkdata_enable '1'\n\toption periodic_statistics_enable '1'\n\n")
    write(cfg / 'tr069_stun', "config stun 'stun'\n\toption enable '0'\n\n")
    write(cfg / 'tr069_udp', "config udp 'udp'\n\toption enable '0'\n\n")
    write(cfg / 'dropbear', "config dropbear\n\toption Port '22'\n\toption enable '1'\n\n")
    write(cfg / 'rpcd', "config login 'local'\n\toption username 'admin'\n\nconfig login 'remote'\n\toption username 'assist'\n\nconfig login 'wizard'\n\toption username 'wizard'\n\n")
    write(cfg / 'wireless', "config wifi-iface 'cfg053579'\n\toption device 'wifi0'\n\nconfig wifi-iface 'cfg063579'\n\toption device 'wifi1'\n\n" + ("config wifi-iface 'cfg0c3579'\n\toption device 'wifi1'\n\n" if backhaul else ''))
    write(cfg / 'repacd', "config repacd 'repacd'\n\toption Role 'CAP'\n\nconfig MAPConfig 'MAPConfig'\n\toption Enable '1'\n\n")
    write(root / 'etc/rc.local', "# Put your custom commands here\n\nexit 0\n")
    write(root / 'etc/sysupgrade.conf', "## This file contains files and directories that should\n## be preserved during an upgrade.\n\n/etc/easycwmp/.backup.xml\n")
    write(root / 'etc/hotplug.d/iface/99-upnpc4agent', "#!/bin/sh\nlogger upnp mapping\n", 0o755)
    write(root / 'rom/lib/functions/aei_getExt_crInfo', "#!/bin/sh\n", 0o755)
    for i, name in enumerate(ISP + ['owner-control']):
        start = '11' if name == 'owner-control' else '90'
        if name != 'owner-control':
            write(root / 'etc/init.d' / name, INIT_STUB.replace('{start}', start), 0o755)
            os.symlink(f'../init.d/{name}', root / f'etc/rc.d/S{start}{name}')
    write(stubs / 'uci', UCI_STUB, 0o755)
    write(stubs / 'ubus', f"#!/bin/sh\necho '{json.dumps({'model_name': model, 'release': {'revision': firmware}})}'\n", 0o755)
    write(stubs / 'jsonfilter', "#!/usr/bin/env python3\nimport json,sys\nd=json.load(sys.stdin)\nfor k in sys.argv[2].lstrip('@.').split('.'): d=d.get(k,'') if isinstance(d,dict) else ''\nprint(d)\n", 0o755)
    write(stubs / 'df', "#!/bin/sh\necho 'Filesystem 1K-blocks Used Available Use% Mounted on'\necho 'overlay 7796 900 6400 12% /etc'\n", 0o755)
    write(stubs / 'id', "#!/bin/sh\necho 0\n", 0o755)
    return root, stubs


def payload(base):
    p = base / 'work'; (p / 'payload/studio/web').mkdir(parents=True)
    shutil.copy(HERE / 'setup.sh', p / 'setup.sh')
    for name in ['boot.sh', 'owner-diagnostics.js', 'owner-logs.js', 'owner-log-reader.cgi', 'owner-diagnostics-menu.json', 'owner-diagnostics-acl.json', 'tr069-cron-guard.sh', 'owner-control.init', 'studio-rollback.sh', 'studio/ssh-expire.sh', 'studio/admin.lua', 'studio/web/app.js']:
        write(p / 'payload' / name, f'# {name}\n')
    # The init stub gives owner-control a real enable action in the fake root.
    write(p / 'payload/owner-control.init', INIT_STUB.replace('{start}', '11'), 0o755)
    return p


def run(work, root, stubs, *args):
    env = dict(os.environ, ORBIT_ROOT=str(root), PATH=f'{stubs}:{os.environ["PATH"]}')
    return subprocess.run(['sh', str(work / 'setup.sh'), *args], cwd=work, env=env, capture_output=True, text=True)


def check(name, condition, detail=''):
    results.append((name, bool(condition)))
    print(('PASS ' if condition else 'FAIL ') + name + ('' if condition else f'\n     {detail}'))


def snapshot(root):
    files = {}
    for path in sorted((root / 'etc').rglob('*')):
        rel = str(path.relative_to(root))
        if path.is_symlink(): files[rel] = 'link:' + os.readlink(path)
        elif path.is_file(): files[rel] = path.read_bytes()
    return files


def main():
    with tempfile.TemporaryDirectory() as tmp:
        base = pathlib.Path(tmp)
        for label, kwargs, needle in [('wrong model', {'model': 'AP-OTHER'}, 'unsupported model'),
                                      ('untested firmware', {'firmware': '0.12.0'}, 'untested'),
                                      ('missing backhaul section', {'backhaul': False}, 'mesh backhaul')]:
            case = base / label.replace(' ', '-'); root, stubs = make_root(case, **kwargs); work = payload(case)
            before = snapshot(root); r = run(work, root, stubs, 'install')
            check(f'install refuses a {label} and changes nothing', r.returncode != 0 and needle in r.stderr and snapshot(root) == before, r.stdout + r.stderr)
        case = base / 'forced'; root, stubs = make_root(case, firmware='0.12.0'); work = payload(case)
        r = run(work, root, stubs, 'check', '--force-untested-firmware')
        check('--force-untested-firmware lets preflight continue with a warning', r.returncode == 0 and 'WARNING' in r.stdout, r.stderr)

        case = base / 'main'; root, stubs = make_root(case); work = payload(case)
        original = snapshot(root)
        r = run(work, root, stubs, 'install')
        check('fresh install succeeds', r.returncode == 0, r.stdout + r.stderr)
        etc = root / 'etc'
        check('original files and startup links are archived first', (etc / 'owner-control/original-files.tar.gz').exists() and (etc / 'owner-control/originals-format').read_text().strip() == 'generic-1')
        check('ISP flags are written as 0', all("'0'" in (etc / 'config' / c).read_text() and "'1'" not in (etc / 'config' / c).read_text().replace("'1'", "'1'", 0) for c in ['fpt_agent', 'bulkdata']) and "enable '1'" not in (etc / 'config/easycwmp').read_text())
        check('ISP services lose their startup links, other links stay', not any((etc / 'rc.d').glob('S??easycwmpd')) and not any((etc / 'rc.d').glob('S??fpt_agent')) and any((etc / 'rc.d').glob('S??dropbear')))
        check('provider support logins are removed, admin stays', "'assist'" not in (etc / 'config/rpcd').read_text() and "'wizard'" not in (etc / 'config/rpcd').read_text() and "'admin'" in (etc / 'config/rpcd').read_text())
        check('dropbear is left to the post-window finisher', "enable '1'" in (etc / 'config/dropbear').read_text() and (root / 'tmp/orbit-finish.sh').exists())
        rc = (etc / 'rc.local').read_text()
        check('rc.local hook sits before exit 0', rc.index('# BEGIN owner-control') < rc.index('exit 0'))
        check('UPnP helper keeps its shebang and gains the guard', (etc / 'hotplug.d/iface/99-upnpc4agent').read_text().startswith('#!/bin/sh\n# Owner control'))
        check('owner-control starts at boot', (etc / 'rc.d/S11owner-control').is_symlink())
        installed = snapshot(root)
        r = run(work, root, stubs, 'install')
        again = snapshot(root); again.pop('etc/owner-control/installed', None); installed.pop('etc/owner-control/installed', None)
        check('a second install is idempotent', r.returncode == 0 and again == installed and 'keeping the originals' in r.stdout, [k for k in set(again) | set(installed) if again.get(k) != installed.get(k)])
        r = run(work, root, stubs, 'status')
        check('status reports the installation', r.returncode == 0 and 'owner-control installed: yes' in r.stdout and 'generic-1' in r.stdout)
        before = snapshot(root); r = run(work, root, stubs, 'uninstall', '--dry-run')
        check('uninstall --dry-run changes nothing', r.returncode == 0 and snapshot(root) == before and 'would restore /etc/config/easycwmp' in r.stdout, r.stdout + r.stderr)
        r = run(work, root, stubs, 'uninstall')
        restored = snapshot(root)
        diff = [k for k in set(original) | set(restored) if original.get(k) != restored.get(k)]
        check('uninstall restores every original file and link byte for byte', r.returncode == 0 and not diff, diff or r.stderr)

        case = base / 'keep'; root, stubs = make_root(case); work = payload(case)
        r = run(work, root, stubs, 'install', '--keep-isp-management')
        etc = root / 'etc'
        check('--keep-isp-management leaves ISP settings and logins alone', r.returncode == 0 and "enabled '1'" in (etc / 'config/fpt_agent').read_text() and "'assist'" in (etc / 'config/rpcd').read_text() and any((etc / 'rc.d').glob('S??easycwmpd')))
    failed = [n for n, ok in results if not ok]
    print(f'\n{len(results) - len(failed)}/{len(results)} setup checks passed.')
    sys.exit(1 if failed else 0)


if __name__ == '__main__':
    main()

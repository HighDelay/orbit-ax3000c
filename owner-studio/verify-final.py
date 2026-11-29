"""Record final public checks and private configuration recovery evidence."""
import concurrent.futures
import datetime
import hashlib
import io
import json
import os
import pathlib
import re
import socket
import sys
import tarfile
import urllib.parse
import urllib.request

ROOT=pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0,str(ROOT))
import temporary_test_client as r

sid=r.login()
def call(o,m,p=None):return r.call(sid,o,m,p)
def cgi(action):return json.loads(r.request(r.BASE+'/cgi-bin/orbit-admin',json.dumps({'sid':sid,'action':action}).encode()))
checks={}
manifest=json.loads((ROOT/'owner-studio/build-manifest.json').read_text())
for name in ['index.html','app.js','core.js','transaction.js','style.css']:
    value=r.request(r.BASE+'/owner/'+name)
    checks['published_'+name]=hashlib.sha256(value).hexdigest()==manifest['studio/web/'+name]
maintenance=cgi('status')
checks['ssh_window_closed']=not maintenance['active']
checks['configuration_confirmation_finished']=not maintenance['configuration_pending']
try:
    connection=socket.create_connection(('192.168.1.81',22),.5);connection.close();closed=False
except OSError:closed=True
checks['tcp_22_closed']=closed
schedules=cgi('schedule_list')['schedules']
checks['no_owner_schedules']=schedules==[]
startup=call('oui.system','init_list')['initscripts']
services=call('service','list')
protected=['easycwmpd','fpt_agent','bulkdatad','remotegui','obuspa','rtty','dropbear','tr069_stund','tr069_udp','tr069_udpechoclient']
for name in protected:
    checks['autostart_disabled_'+name]=not next((x.get('enabled',False) for x in startup if x['name']==name),False)
    checks['not_running_'+name]=not any(x.get('running') for x in services.get(name,{}).get('instances',{}).values())
wireless=call('network.wireless','status')
checks['both_radios_up']=all(wireless.get(name,{}).get('up') for name in ['wifi0','wifi1'])
for name in ['eth0','eth1']:
    checks[name+'_carrier']=bool(call('network.device','status',{'name':name}).get('carrier'))
current={name:call('uci','get',{'config':name})['values'] for name in ['wireless','network','firewall','dropbear','system']}
baseline=json.loads((ROOT/'studio-live-before.private.json').read_text())
for name in current:checks['preserved_'+name]=current[name]==baseline[name]
checks['no_test_marker']='orbit_probe' not in current['system']['ntp']
checks['main_dhcp_server_disabled']=call('uci','get',{'config':'dhcp'})['values']['lan']['ignore']=='1'
checks['admin_session_has_no_staged_edits']=not call('uci','changes').get('changes')
valid_sensors=[x for x in call('data_repo.device_info.temperature','getSensorStatus')['status'] if isinstance(x.get('value'),(float,int)) and -40<=x['value']<=150]
checks['six_valid_temperature_sensors']=len(valid_sensors)==6
stock=r.request(r.BASE+'/')
checks['stock_dashboard_available']=b'<html' in stock.lower()
checks['stock_diagnostics_links_to_orbit']=b'Open Orbit owner dashboard' in r.request(r.BASE+'/views/owner-diagnostics.js')

archive=r.request(r.BASE+'/cgi-bin/cgi-backup',urllib.parse.urlencode({'sessionid':sid}).encode(),'application/x-www-form-urlencoded',30)
assert archive.startswith(b'\x1f\x8b')
r.private_write(ROOT/'studio-final-config-backup.private.tar.gz',archive)
with tarfile.open(fileobj=io.BytesIO(archive),mode='r:gz') as final,tarfile.open(ROOT/'studio-before-config-backup.tar.gz','r:gz') as before:
    names=set(final.getnames())
    for path in ['etc/owner-control/studio/web/index.html','etc/owner-control/studio/admin.lua','etc/owner-control/studio/scheduled.lua','etc/orbit-dashboard-before.tar.gz','etc/init.d/owner-control','etc/rc.local']:
        checks['export_contains_'+path]=path in names
    for name in ['easycwmp','fpt_agent','bulkdata','rpcd','dropbear','wireless','network','firewall','dhcp']:
        path='etc/config/'+name
        checks['saved_bytes_preserved_'+name]=final.extractfile(path).read()==before.extractfile(path).read()
    for path in ['etc/owner-control/studio/admin.lua','etc/owner-control/studio/admin-lib.lua','etc/owner-control/studio/expiry.lua','etc/owner-control/studio/ssh-expire.sh','etc/owner-control/studio/scheduled.lua']:
        checks['exported_backend_matches_'+path.rsplit('/',1)[-1]]=hashlib.sha256(final.extractfile(path).read()).hexdigest()==manifest[path.removeprefix('etc/owner-control/')]

result={'time':datetime.datetime.now(datetime.timezone.utc).isoformat(),'url':r.BASE+'/owner/','firmware':call('system','board')['release']['revision'],'uptime_seconds':call('system','info')['uptime'],'checks':checks,'passed':sum(checks.values()),'total':len(checks),'temperature_sensors':len(valid_sensors),'enabled_owner_schedules':sum(bool(x['enabled']) for x in schedules)}
(ROOT/'studio-final-verification.json').write_text(json.dumps(result,indent=2)+'\n')
print(json.dumps({'passed':result['passed'],'total':result['total'],'failed':[k for k,v in checks.items() if not v],'firmware':result['firmware'],'uptime_seconds':result['uptime_seconds']},indent=2))
assert all(checks.values()),'Final state verification failed'

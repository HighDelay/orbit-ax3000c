"""Verify authenticated fixed-purpose operations and actual timed SSH rollback."""
import json
import os
import pathlib
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request

ROOT=pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0,str(ROOT))
import temporary_test_client as r
HOST = os.environ.get("AX3000C_HOST") or sys.exit("Set AX3000C_HOST to the access point address, for example: export AX3000C_HOST=192.168.1.1")

sid=r.rpc({'jsonrpc':'2.0','id':1,'method':'call','params':['0'*32,'session','login',{'username':'admin','password':r.PASSWORD,'timeout':1800}]})['result'][1]['ubus_rpc_session']
checks=[]
def passed(message):
    checks.append(message);print('PASS '+message,flush=True)
def api(action,values=None,session=sid,content='application/json',raw=None):
    body=raw if raw is not None else json.dumps({'sid':session,'action':action,**(values or {})}).encode()
    req=urllib.request.Request(r.BASE+'/cgi-bin/orbit-admin',data=body,headers={'Content-Type':content,'X-Orbit-Request':'1'})
    try:
        with r.OPENER.open(req,timeout=30) as response:return response.status,json.load(response)
    except urllib.error.HTTPError as error:return error.code,json.load(error)
def call(obj,method,values=None):return r.call(sid,obj,method,values)
def config(name):return call('uci','get',{'config':name})['values']
def reachable():
    try:
        with socket.create_connection((HOST,22),timeout=.5):return True
    except OSError:return False

baseline={k:config(k) for k in ['wireless','network','firewall','dropbear','system']}
r.private_write(ROOT/('studio-live-before-'+str(int(time.time()))+'.private.json'),json.dumps(baseline,indent=2).encode())
try:
    assert api('status',session='0'*32)[0]==403
    assert api('status',content='text/plain')[0]==415
    assert api('status',raw=b'x'*4097)[0]==413
    assert api('status')[0]==200
    passed('Authentication, JSON-only POST and request size limits enforced')
    for action,values in [
        ('service',{'service':'fpt_agent','method':'start'}),
        ('service',{'service':'../../etc/init.d/dropbear','method':'start'}),
        ('diagnostic',{'tool':'ping','host':'192.168.1.1;touch /tmp/orbit-injection'}),
        ('diagnostic',{'tool':'shell','host':'192.168.1.1'}),
        ('schedule_add',{'schedule':{'action':'reboot;id','hour':2,'minute':4,'days':[0],'enabled':False}}),
        ('schedule_add',{'schedule':{'action':'reboot','hour':2,'minute':61,'days':[0],'enabled':False}}),
        ('schedule_add',{'schedule':{'action':'reboot','hour':2,'minute':4,'days':[0,0],'enabled':False}}),
    ]:
        code,result=api(action,values);assert code==400,(action,code,result)
    passed('Arbitrary commands, shell injection, protected ISP services and invalid schedules rejected')
    original_schedules=api('schedule_list')[1]['schedules'];assert isinstance(original_schedules,list)
    code,created=api('schedule_add',{'schedule':{'action':'restart-dns','hour':3,'minute':7,'days':[0],'enabled':False}});assert code==200,created
    created_id=next(x['id'] for x in created['schedules'] if x not in original_schedules)
    assert api('schedule_list')[1]['schedules']==created['schedules']
    code,deleted=api('schedule_delete',{'id':created_id});assert code==200 and deleted['schedules']==original_schedules
    passed('Disabled schedule can be saved, read and removed; no scheduled actions left enabled')

    assert not reachable()
    started=time.monotonic();code,opened=api('ssh_open');assert code==200,opened
    deadline=time.monotonic()+12
    while not reachable() and time.monotonic()<deadline:time.sleep(.4)
    assert reachable(),'SSH did not open'
    fw=config('firewall');db=config('dropbear')
    rule=next(v for v in fw.values() if v.get('name')=='Reject-LAN-SSH')
    assert rule['src_ip']==['!'+opened['address']]
    assert fw['orbit_ssh_v6']['family']=='ipv6' and fw['orbit_ssh_v6']['target']=='REJECT'
    assert all(v.get('enabled')=='0' for v in fw.values() if v.get('name') in ['Allow-SSH-WAN-IPv4','Allow-SSH-WAN-IPv6'])
    assert next(v for v in db.values() if v.get('.type')=='dropbear')['enable']=='1'
    env=os.environ.copy();env.update(SSH_ASKPASS=str(ROOT/'router-askpass.sh'),SSH_ASKPASS_REQUIRE='force')
    result=subprocess.run(['ssh','-F','/dev/null','-o','StrictHostKeyChecking=accept-new','-o','UserKnownHostsFile='+str(ROOT/'router-known-hosts'),'-o','PubkeyAuthentication=no','-o','IdentityAgent=none','-o','NumberOfPasswordPrompts=1','-o','ConnectTimeout=6','-o','LogLevel=ERROR','root@'+HOST,'id -u'],env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=12,start_new_session=True)
    assert result.returncode==0 and result.stdout.strip()==b'0'
    passed('Timed SSH opens with restricted source rules and authenticates as root')
    # Do not call CGI status while waiting: the independent timer must close it.
    print('Waiting for the independent 80-second SSH expiry…',flush=True)
    while time.monotonic()-started<84:time.sleep(1)
    assert not reachable(),'SSH remained reachable after its expiry'
    assert config('firewall')==baseline['firewall']
    assert config('dropbear')==baseline['dropbear']
    assert not api('status')[1]['active']
    passed('Independent SSH expiry stops the daemon and exactly restores firewall and Dropbear settings')
    code,opened=api('ssh_open');assert code==200,opened
    assert api('ssh_close')[0]==200
    assert not reachable() and config('firewall')==baseline['firewall'] and config('dropbear')==baseline['dropbear']
    passed('Manual SSH closure also restores the complete saved configuration')
    assert config('network')==baseline['network'] and config('wireless')==baseline['wireless']
    passed('Main network, Wi-Fi and mesh-facing wireless configuration unchanged')
finally:
    # A failed assertion must still close a window opened by this test.
    try:
        if api('status')[1].get('active'):api('ssh_close')
    except Exception:pass
    (ROOT/'studio-live-results.json').write_text(json.dumps({'checks':checks},indent=2)+'\n')

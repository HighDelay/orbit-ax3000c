import assert from 'node:assert/strict';
import {validIP,validIPv4,validMask,validateField,Draft,escapeHTML} from './core.mjs';
import {stageAndApply,guestPlan,hasChanges,guestOverride,localGuestSettings} from './transaction.mjs';

let checks=0;
function check(name,fn){fn();checks++;console.log(`PASS ${name}`);}
check('IP and mask validation rejects malformed addresses',()=>{
 for(const x of ['192.168.1.1','0.0.0.0','255.255.255.255'])assert(validIPv4(x));
 for(const x of ['256.1.1.1','01.2.3.4','1.2.3','1.2.3.4;id'])assert(!validIPv4(x));
 for(const x of ['::','::1','2001:db8::1','1:2:3:4:5:6:7:8'])assert(validIP(x));
 for(const x of [':1','1:',':',':::','1::2::3','1:2:3:4:5:6:7:8::','1:2:3:4:5:6:7:'])assert(!validIP(x));
 assert(validMask('255.255.254.0'));assert(!validMask('255.0.255.0'));
});
check('Credentials, ports, arrays and control characters are validated',()=>{
 assert(validateField('wireless','ssid','🌸'.repeat(9)));
 assert(!validateField('wireless','key','good-password'));
 assert(validateField('wireless','key','short'));
 assert(validateField('wireless','sae_password','a'.repeat(64)));
 assert(validateField('network','dns',['1.1.1.1','bad;host']));
 assert(!validateField('network','dns',['1.1.1.1','2606:4700:4700::1111']));
 assert(validateField('firewall','dest_port','65536'));
 assert(validateField('firewall','dest_port','900-100'));
 assert(!validateField('firewall','dest_port','22,443 1000-2000'));
 assert(validateField('firewall','src_ip','10.0.0.1/33'));
 assert(validateField('system','timezone','$(id)'));
 assert(!validateField('wireless','txpower','2000'));assert(validateField('wireless','txpower','2001'));assert(validateField('wireless','txpower','3100'));
 assert(validateField('wireless','ssid','a\u0007b'));
 assert.equal(escapeHTML('<script>"&'), '&lt;script&gt;&quot;&amp;');
});
check('Draft keeps list boundaries and masks credentials',()=>{
 const d=new Draft();d.set('x','s','dns',['a,b'],['a','b']);assert.equal(d.list().length,1);
 d.set('wireless','s','key','old-password','new-password');assert(d.list().find(x=>x.option==='key').secret);
 d.set('wireless','s','key','old-password','old-password');assert.equal(d.list().length,1);
});
check('Guest plan blocks private IPv4, AP input and all IPv6 forwarding',()=>{
 const rows=guestPlan({lanZone:'lan',lanAddress:'192.168.1.20'});
 const get=id=>rows.find(x=>x.section===id)?.newValue.values;
 assert.equal(get('orbitguest').ipv6,'0');
 const zone=rows.find(x=>x.config==='firewall'&&x.section==='orbitguest').newValue.values;
 assert.equal(zone.input,'REJECT');assert.equal(zone.forward,'REJECT');assert.equal(zone.family,'any');
 assert.equal(get('orbitguest_ipv6').target,'REJECT');assert.equal(get('orbitguest_ipv6').family,'ipv6');
 for(const ip of ['10.0.0.0/8','192.168.0.0/16','172.16.0.0/12'])assert(rows.some(x=>x.newValue.values.dest_ip===ip&&x.newValue.values.target==='REJECT'));
 assert.equal(get('orbitguest_dns').dest_port,'53');assert.equal(get('orbitguest_dhcp').dest_port,'67');
 assert.throws(()=>guestPlan({lanZone:'lan',lanAddress:'192.168.50.81'}),/overlaps/);
 assert.throws(()=>guestPlan({lanZone:'lan',lanAddress:'192.168.1.20',lanMask:16}),/overlaps/);
 assert.throws(()=>guestPlan({address:'192.168.999.1',lanZone:'lan',lanAddress:'192.168.1.20'}));
});
check('Isolated SSIDs cannot be cloned back into the main mesh LAN',()=>{
 assert.equal(localGuestSettings.wsplcd_unmanaged,'1');assert.equal(localGuestSettings.repacd_security_unmanaged,'1');assert.equal(localGuestSettings.map,'0');assert.equal(localGuestSettings.MapBSSType,'0');
 const original='0:0:0:T2xk:MTIzNDU2Nzg5MA==:0x0020:0:1, unchanged-slot';
 const result=guestOverride(original,{...localGuestSettings,disabled:'0',ssid:'Guest 🌸',key:'new-guest-pass'});
 const first=result.split(',')[0].split(':');assert.equal(first[0],'0');assert.equal(first[2],'1');assert.equal(first[6],'0');assert.equal(first[7],'1');assert.equal(result.split(',')[1].trim(),'unchanged-slot');
 assert.equal(new TextDecoder().decode(Uint8Array.from(atob(first[3]),x=>x.charCodeAt(0))),'Guest 🌸');
 assert.equal(guestOverride(original,{disabled:'0',network:'lan'}).split(':')[0],'1');
});
check('Guest mesh copies are matched by SSID and recreated when the firmware dropped them',()=>{
 const enc=v=>btoa(v),hotspot=`0:0:0:${enc('Hotspot')}:${enc('1234567890')}:0x0060:0:1`,guestSlot=`0:0:0:${enc('Guest')}:${enc('1234567890')}:0x0020:0:1`;
 // Matched slot is edited in place, other slots untouched.
 let r=guestOverride(`${hotspot}, ${guestSlot}`,{ssid:'Guest2',auth:'0x0060'},'Guest').split(', ');
 assert.equal(r[0],hotspot);assert.equal(atob(r[1].split(':')[3]),'Guest2');assert.equal(r[1].split(':')[5],'0x0060');
 // Missing slot is recreated at the front instead of overwriting the hotspot.
 r=guestOverride(hotspot,{network:'lan',disabled:'1',ssid:'Guest',key:'k',isolate:'0',hidden:'0',ieee80211r:'1',auth:'0x0020'},'Guest').split(', ');
 assert.equal(r.length,2);assert.equal(r[1],hotspot);assert.deepEqual(r[0].split(':').map((x,i)=>i===3||i===4?atob(x):x),['0','0','0','Guest','k','0x0020','0','1']);
});

const rows=[{config:'system',section:'main',option:'hostname',oldValue:'ap',newValue:'new-ap',label:'Hostname'}];
function fake({staged=false,conflict=false,failSet=false,failApply=false}={}){
 const calls=[];
 const call=async(o,m,p={})=>{calls.push([o,m,p]);if(m==='changes')return {changes:staged?{network:[['set']]}:{}};if(m==='get')return {values:{main:{hostname:conflict?'someone-else':'ap'}}};if(m==='set'&&failSet)throw new Error('stage failed');if(m==='apply'&&failApply)throw new Error('lost connection');return {};};
 return {calls,call};
}
{
 const f=fake(),pending=[];await stageAndApply(f.call,rows,{onPending:p=>pending.push(p)});
 assert.deepEqual(f.calls.find(x=>x[1]==='apply')[2],{rollback:true,timeout:90});assert.equal(pending.length,1);assert(!f.calls.some(x=>x[1]==='confirm'));checks++;console.log('PASS applies with router-owned rollback; never auto-confirms');
}
for(const [opts,message] of [[{staged:true},'staged'],[{conflict:true},'changed elsewhere']]){
 const f=fake(opts);await assert.rejects(stageAndApply(f.call,rows),new RegExp(message));assert(!f.calls.some(x=>['set','apply','revert'].includes(x[1])));checks++;console.log(`PASS prevents overwriting ${message}`);
}
{
 const f=fake({failSet:true});await assert.rejects(stageAndApply(f.call,rows),/stage failed/);assert(f.calls.some(x=>x[1]==='revert'));assert(!f.calls.some(x=>x[1]==='apply'));checks++;console.log('PASS cleans staged writes after a staging failure');
}
{
 const f=fake({failApply:true}),pending=[];await assert.rejects(stageAndApply(f.call,rows,{onPending:p=>pending.push(p)}),/lost connection/);assert.equal(pending.length,1);assert(!f.calls.some(x=>x[1]==='revert'||x[1]==='confirm'));checks++;console.log('PASS preserves recovery state after an ambiguous apply reply');
}
{
 const f=fake();await assert.rejects(stageAndApply(f.call,rows,{maintenance:async()=>true}),/SSH/);assert.equal(f.calls.length,0);checks++;console.log('PASS settings and maintenance windows cannot overlap');
}
assert(!hasChanges({changes:{wireless:[]}}));assert(hasChanges({changes:{wireless:[['set']]}}));
console.log(`${checks} checks passed.`);

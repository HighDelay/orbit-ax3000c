import {equal,meaningful,validIPv4} from './core.mjs';

export function hasChanges(result){return Object.values(result?.changes||{}).some(v=>Array.isArray(v)?v.length:Object.keys(v||{}).length);}

// All writes stay in this session's UCI staging area until a reviewed apply.
// The router owns the rollback timer; closing the tab does not cancel it.
const sortedValues=v=>Object.fromEntries(Object.entries(v||{}).sort(([a],[b])=>a<b?-1:1).map(([k,x])=>[k,Array.isArray(x)?x.map(String):String(x)]));
const sameValues=(a,b)=>equal(sortedValues(a),sortedValues(b));
export async function stageAndApply(call, changes, {onPending=()=>{}, maintenance=async()=>false}={}) {
 if(!changes.length)throw new Error('There are no changes to apply.');
 if(changes.some(x=>x.error))throw new Error('Correct the highlighted values before applying.');
 if(await maintenance())throw new Error('Close the temporary SSH window before applying settings.');
 if(hasChanges(await call('uci','changes')))throw new Error('This admin session has other staged changes. Resolve them in the stock dashboard first.');
 const configs=[...new Set(changes.map(x=>x.config))];
 const current={};
 for(const config of configs)current[config]=(await call('uci','get',{config})).values||{};
 for(const row of changes){
  const now=current[row.config][row.section];
  if(row.option==='.create'){
   if(now)throw new Error(`The section ${row.section} already exists. Refresh before continuing.`);
  }else if(row.option==='.delete'){
   if(row.oldValue!==undefined&&!sameValues(meaningful(now),row.oldValue))throw new Error(`${row.label} changed elsewhere. Refresh and review again.`);
  }else if(!equal(now?.[row.option],row.oldValue))throw new Error(`${row.label} changed elsewhere. Discard this draft and refresh.`);
 }
 const staged=new Set();let applying=false;
 try{
  for(const row of changes){
   staged.add(row.config);
   if(row.option==='.create'){
    const {type,values}=row.newValue;
    await call('uci','add',{config:row.config,type,name:row.section,values});
   }else if(row.option==='.delete')await call('uci','delete',{config:row.config,section:row.section});
   else if(row.newValue===undefined||row.newValue==='')await call('uci','delete',{config:row.config,section:row.section,option:row.option});
   else await call('uci','set',{config:row.config,section:row.section,values:{[row.option]:row.newValue}});
  }
  // Persist the banner before the call: changing LAN/Wi-Fi can lose its reply.
  applying=true;onPending({deadline:Date.now()+90000,kind:'settings',configs});
  await call('uci','apply',{rollback:true,timeout:90});
 }catch(error){
  // If apply was attempted, its outcome is ambiguous on a lost connection.
  // Never confirm implicitly or erase the recovery banner in that case.
  if(!applying)for(const config of staged)await call('uci','revert',{config}).catch(()=>{});
  throw error;
 }
}

export function subnetOverlaps(a,b,mask=24){
 const n=s=>s.split('.').reduce((v,x)=>(v*256+Number(x))>>>0,0);
 const m=(0xffffffff<<(32-mask))>>>0;
 return ((n(a)&m)>>>0)===((n(b)&m)>>>0);
}

export const localGuestSettings=Object.freeze({network:'orbitguest',isolate:'1',wsplcd_unmanaged:'1',repacd_security_unmanaged:'1',SteeringDisabled:'1',map:'0',MapBSSType:'0',mapVlanID:'0',map8021qvlan:'0',wps_pbc:'0',wps_pbc_enable:'0'});

const decodeB64=value=>{try{return new TextDecoder().decode(Uint8Array.from(atob(value),c=>c.charCodeAt(0)));}catch{return null;}};
export function guestOverride(original,settings,match){
 // The firmware can drop a slot while its SSID is off the LAN, so find the
 // slot by its saved SSID and recreate it at the front when it is missing.
 const slots=String(original).split(',').map(x=>x.trim()).filter(Boolean);
 let index=match===undefined?0:slots.findIndex(x=>decodeB64(x.split(':')[3]??'')===String(match));
 if(index<0){slots.unshift(['0','0','0','','',settings.auth||'0x0020','0','1'].join(':'));index=0;}
 const parts=(slots[index]||'').split(':');
 if(parts.length!==8)throw new Error('The vendor guest template changed; refresh before editing.');
 const encode=value=>btoa(String.fromCharCode(...new TextEncoder().encode(String(value))));
 // Vendor fields: enabled, hidden, isolated, encoded SSID, encoded key,
 // auth type, VAP mode, 802.11r. A local isolated SSID stays out of mesh cloning.
 parts[0]=settings.network==='orbitguest'||settings.disabled==='1'?'0':'1';
 for(const [option,index] of [['hidden',1],['isolate',2],['ieee80211r',7]])if(settings[option]!==undefined)parts[index]=settings[option];
 if(settings.ssid!==undefined)parts[3]=encode(settings.ssid);
 if(settings.key!==undefined)parts[4]=encode(settings.key);
 if(settings.auth)parts[5]=settings.auth;
 slots[index]=parts.join(':');return slots.join(', ');
}

// Guest traffic is routed into the existing LAN uplink, with private and
// special-use destinations rejected before Internet forwarding. IPv6 is off.
export function guestPlan({address='192.168.50.1',lanZone,lanAddress,lanMask=24}){
 if(!validIPv4(address)||!/^192\.168\.\d{1,3}\.1$/.test(address))throw new Error('Use 192.168.x.1 for the guest gateway.');
 if(subnetOverlaps(address,lanAddress,Math.min(24,lanMask)))throw new Error('The guest subnet overlaps the main LAN.');
 const create=(config,section,type,values,label)=>({config,section,option:'.create',oldValue:undefined,newValue:{type,values},label});
 const blocks=['0.0.0.0/8','10.0.0.0/8','100.64.0.0/10','127.0.0.0/8','169.254.0.0/16','172.16.0.0/12','192.0.0.0/24','192.168.0.0/16','198.18.0.0/15','224.0.0.0/4','240.0.0.0/4'];
 return [
  create('network','orbitguest','interface',{type:'bridge',proto:'static',ipaddr:address,netmask:'255.255.255.0',ipv6:'0',delegate:'0'},'Isolated guest bridge'),
  create('dhcp','orbitguest','dhcp',{interface:'orbitguest',start:'100',limit:'100',leasetime:'12h',ignore:'0',dhcpv6:'disabled',ra:'disabled',ndp:'disabled',dhcp_option:[`6,${address}`]},'Guest address pool and DNS'),
  create('firewall','orbitguest','zone',{name:'orbitguest',network:['orbitguest'],input:'REJECT',output:'ACCEPT',forward:'REJECT',family:'any'},'Guest zone: block access to this AP over IPv4 and IPv6'),
  create('firewall','orbitguest_ipv6','rule',{name:'Orbit guest: block IPv6 forwarding',src:'orbitguest',dest:'*',proto:'all',family:'ipv6',target:'REJECT'},'Block guest IPv6 forwarding'),
  create('firewall','orbitguest_dhcp','rule',{name:'Orbit guest: DHCP',src:'orbitguest',proto:'udp',src_port:'68',dest_port:'67',target:'ACCEPT',family:'ipv4'},'Allow guest DHCP'),
  create('firewall','orbitguest_dns','rule',{name:'Orbit guest: DNS',src:'orbitguest',proto:'tcp udp',dest_port:'53',target:'ACCEPT',family:'ipv4'},'Allow guest DNS'),
  ...blocks.map((cidr,i)=>create('firewall',`orbitguest_block${i}`,'rule',{name:`Orbit guest: block ${cidr}`,src:'orbitguest',dest:lanZone,dest_ip:cidr,proto:'all',target:'REJECT',family:'ipv4'},`Protect private destination ${cidr}`)),
  create('firewall','orbitguest_internet','forwarding',{src:'orbitguest',dest:lanZone},'Forward public guest traffic to uplink')
 ];
}

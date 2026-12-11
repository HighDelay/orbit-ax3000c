import {escapeHTML as h,bytes,duration,Draft,rpc,pool,svgChart,meaningful,validIP,validIPv4,validMask} from './core.mjs';
import {stageAndApply,guestPlan,localGuestSettings,guestOverride} from './transaction.mjs';
import {icon,brandMark} from './icons.mjs';

const ORBIT_VERSION='1.3';
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const draft=new Draft();
const state={sid:sessionStorage.getItem('orbit_sid')||sessionStorage.getItem('sid')||'',data:{},config:{},errors:{},page:'overview',wifiTab:'primary',logTab:'syslog',sensor:'tsens_tz_sensor2',port:'eth0',history:[],cpu:null,previous:null,loading:false,applying:false,authenticated:false,search:'',log:'',schedules:[],pending:null,scan:{},scanning:null,speedtest:null,optional:{},names:{},separateSSID:null,rec:{res:60,dev:'eth0',data:null,time:0,loading:false,error:''},revealed:new Set(),diagOutput:'',tabs:JSON.parse(sessionStorage.getItem('orbit_tabs')||'{}')};
try{state.pending=JSON.parse(sessionStorage.getItem('orbit_pending')||'null');}catch{}
// Transfer a recovery session only when the owner uses the reconnect button.
// The fragment never goes to the web server and is removed from history now.
if(location.hash.startsWith('#recover=')){
 try{
  const p=JSON.parse(decodeURIComponent(location.hash.slice(9)));
  if(/^[a-f0-9]{32}$/.test(p.sid)&&p.deadline>Date.now()&&p.deadline<=Date.now()+95000){state.sid=p.sid;state.pending=p;sessionStorage.setItem('orbit_sid',p.sid);sessionStorage.setItem('orbit_pending',JSON.stringify(p));}
 }catch{}
 history.replaceState(null,'',location.pathname+'#network');
}
const pages={
 overview:['overview','Overview','Monitor','Overview','Live traffic, health and the devices on your access point.'],
 clients:['devices','Clients','Monitor','Clients','Wireless devices, their signal, link rates and traffic.'],
 diagnostics:['activity','Diagnostics','Monitor','Diagnostics','Temperatures, port counters, logs and restart records.'],
 wifi:['wifi','Wi-Fi & mesh','Configure','Wi-Fi & mesh','Networks, radios, guest access, mesh and nearby channels.'],
 network:['network','Network & DNS','Configure','Network & DNS','Management address, resolver and bridge behavior.'],
 firewall:['shield','Firewall','Configure','Firewall','Existing policies and your own rules.'],
 system:['sliders','Administration','Maintain','Administration','Device details, services, maintenance access, backups and schedules.']
};
const groups=['Monitor','Configure','Maintain'];
const primary=['cfg053579','cfg063579'], guest=['cfg073579','cfg083579'];
const sensorNames={UBI32:'Network processor',A53SS:'CPU',TOP:'SoC',GEPHY:'Ethernet PHY',wifi0:'2.4 GHz radio',wifi1:'5 GHz radio'};
const protectedServices=new Set(['easycwmpd','fpt_agent','bulkdatad','remotegui','obuspa','rtty','dropbear','tr069_stund','tr069_udp','tr069_udpechoclient']);
const controllableServices=new Set(['dnsmasq','sysntpd','log','collectd','ezmesh','repacd','wsplcd']);
const scheduleActions={'reboot':'Restart access point','wifi24-off':'Turn off 2.4 GHz','wifi24-on':'Turn on 2.4 GHz','wifi5-off':'Turn off 5 GHz','wifi5-on':'Turn on 5 GHz','restart-dns':'Restart DNS service','restart-mesh':'Restart mesh service'};
const cfg=(name,section)=>state.config[name]?.[section]||{};
const entries=name=>Object.entries(state.config[name]||{});
const val=(name,section,option,fallback='')=>draft.get(name,section,option,cfg(name,section)[option]??fallback);
const btn=(text,action,kind='',attrs='',ic='')=>`<button type="button" class="button ${kind}" data-action="${action}" ${attrs}>${ic?icon(ic):''}<span>${text}</span></button>`;
const badge=(text,kind='')=>`<span class="pill ${kind}">${h(text)}</span>`;
const banner=(text,warn=false)=>`<div class="info-banner ${warn?'warning':''}"><span class="info-icon">${icon(warn?'alert':'info')}</span><div>${text}</div></div>`;
const detail=(name,value)=>`<div class="detail-row"><span>${h(name)}</span><strong>${value}</strong></div>`;
const panel=(title,subtitle,body,extra='',className='',ic='')=>`<section class="panel ${className}"><div class="panel-head"><div class="panel-title">${ic?`<span class="panel-icon">${icon(ic)}</span>`:''}<div><h3>${title}</h3>${subtitle?`<p>${subtitle}</p>`:''}</div></div>${extra}</div><div class="panel-body">${body}</div></section>`;
const link=(text,href,ic='arrowRight')=>`<a class="text-link" href="${href}">${text}${icon(ic)}</a>`;
const firmware=()=>state.data.board?.release?.revision?`FPT ${state.data.board.release.revision}`:'FPT firmware';
const privateMAC=mac=>/^.[26ae]/i.test(mac||'');
function linkSpeed(port){const m=/^(\d+)([FH])?$/.exec(port?.speed||'');if(!port?.carrier||!m)return 'No link';const n=Number(m[1]);return `${n>=1000?`${n/1000} Gbps`:`${n} Mbps`}${m[2]==='H'?' · half duplex':''}`;}
// Tables: click a header to sort (ascending, descending, off); tables with
// six or more rows get a filter box. Sort choices persist in this browser.
const tableSeq={};
const strip=html=>String(html??'').replace(/<[^>]*>/g,' ').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/\s+/g,' ').trim();
const UNITS={B:1,KB:1e3,MB:1e6,GB:1e9,TB:1e12,'B/s':1,'KB/s':1e3,'MB/s':1e6,'GB/s':1e9,Kbps:1e3,Mbps:1e6,Gbps:1e9,dBm:1,'°C':1,'%':1,ms:1,s:1};
function sortKey(html){
 // The first line of a cell is its main value; <small> lines are details.
 const t=strip(String(html??'').split(/<small|<br/i)[0]);
 if(!t||t==='—'||/^unknown$/i.test(t))return null;
 let m=t.match(/^(-?\d+(?:\.\d+)?)\s*([A-Za-z°%/]+)?$/);if(m&&(!m[2]||UNITS[m[2]]))return Number(m[1])*(UNITS[m[2]]||1);
 m=t.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)(?:\/(\d+))?$/);if(m)return ((+m[1]*256+ +m[2])*256+ +m[3])*256+ +m[4]+(+m[5]||0)/100;
 m=t.match(/^(?:(\d+)d\s*)?(?:(\d+)h\s*)?(?:(\d+)m\s*)?(?:(\d+)s)?$/);if(m&&m[0])return (+m[1]||0)*86400+(+m[2]||0)*3600+(+m[3]||0)*60+(+m[4]||0);
 m=t.match(/^(\d+)\s*\/\s*(\d+)$/);if(m)return +m[1]+ +m[2];
 return t.toLowerCase();
}
const collator=new Intl.Collator(undefined,{numeric:true,sensitivity:'base'});
function compareKeys(a,b){
 if(a===null||b===null)return a===null?(b===null?0:1):-1;
 if(typeof a==='number'&&typeof b==='number')return a-b;
 if(typeof a==='number')return -1;if(typeof b==='number')return 1;
 return collator.compare(a,b);
}
const sorts=(()=>{try{return JSON.parse(localStorage.getItem('orbit_sorts')||'{}');}catch{return {};}})();
const filters={};
function table(heads,rows,empty='Nothing to show yet.'){
 const base=`${state.page}:${heads.map(strip).join('|')}`,n=tableSeq[base]=(tableSeq[base]||0)+1,key=n>1?`${base}#${n}`:base;
 const sort=sorts[key];let shown=rows;
 if(sort&&heads[sort.col]!==undefined){
  shown=rows.map((cells,i)=>({cells,i,k:sortKey(cells[sort.col])})).sort((a,b)=>{const c=compareKeys(a.k,b.k);return (a.k===null||b.k===null?c:c*sort.dir)||a.i-b.i;}).map(x=>x.cells);
 }
 const filter=filters[key]||'',match=cells=>!filter||cells.map(strip).join(' ').toLowerCase().includes(filter.toLowerCase());
 const th=(x,i)=>{const label=strip(x);if(!label)return `<th>${x}</th>`;const dir=sort?.col===i?sort.dir:0;
  return `<th aria-sort="${dir>0?'ascending':dir<0?'descending':'none'}"><button type="button" class="th-sort ${dir?'active':''}" data-sort-key="${h(key)}" data-col="${i}" title="Sort by ${h(label)}">${x}<span class="sort-mark" aria-hidden="true">${dir>0?'▲':dir<0?'▼':'↕'}</span></button></th>`;};
 const tools=rows.length>=6?`<div class="table-tools"><span class="search-wrap">${icon('search')}<input type="search" class="table-search" data-filter-key="${h(key)}" value="${h(filter)}" aria-label="Filter rows" placeholder="Filter ${rows.length} rows" autocomplete="off"></span><span class="table-count muted small" data-count-key="${h(key)}">${filter?`${shown.filter(match).length} of ${rows.length}`:''}</span></div>`:'';
 return `${tools}<div class="table-wrap"><table data-table-key="${h(key)}"><thead><tr>${heads.map(th).join('')}</tr></thead><tbody>${shown.length?shown.map(cells=>`<tr ${match(cells)?'':'hidden'}>${cells.map(x=>`<td>${x??'—'}</td>`).join('')}</tr>`).join(''):`<tr><td colspan="${heads.length}" class="muted">${h(empty)}</td></tr>`}</tbody></table></div>`;
}
const list=value=>Array.isArray(value)?value:value?[value]:[];
const clock=n=>`${Math.floor(n/60)}:${String(n%60).padStart(2,'0')}`;
const routerClock=()=>{const t=state.data.info?.localtime;return Number.isFinite(t)?new Date(t*1000).toLocaleString([],{timeZone:'UTC',dateStyle:'medium',timeStyle:'short'}):'unknown';};
const time=value=>!value||String(value).startsWith('0001-')?'Clock not synchronized':Number.isFinite(Number(value))?new Date(Number(value)*1000).toLocaleString():new Date(value).toString()==='Invalid Date'?h(value):new Date(value).toLocaleString();
const sensors=()=>list(state.data.sensors?.status).filter(s=>Number.isFinite(s.value)&&s.value>=-40&&s.value<=150);
const lan=()=>list(state.data.interfaces?.interface).find(x=>x.interface==='lan')||{};
const address=()=>lan()['ipv4-address']?.[0]?.address||location.hostname;
const serviceRunning=name=>Object.values(state.data.services?.[name]?.instances||{}).some(x=>x.running);
const api=(object,method,params={},timeout)=>rpc(state.sid,object,method,params,timeout);
const optionalData=new Set(['dataElements','topology','conntrack','disk','speedtests','linkHistory','lanstatus','wifiadv','easymesh','speedCfg','routes4cfg','routes6cfg','opmode','alg','upnpd','ddns','portfwd','dmz','parental','website','dhcpres','remoteweb','captureStatus','nameList','config:aeiRebootTimer','config:aeiWiFiTimer','config:ddns','config:collectd']);

async function backend(action,values={},timeout=18000){
 const response=await fetch('/cgi-bin/orbit-admin',{method:'POST',headers:{'Content-Type':'application/json','X-Orbit-Request':'1'},body:JSON.stringify({sid:state.sid,action,...values}),signal:AbortSignal.timeout(timeout)});
 const result=await response.json();
 if(!response.ok||result.error)throw new Error(result.error||`HTTP ${response.status}`);
 return result;
}
function toast(message,error=false){const el=document.createElement('div');el.className=`toast ${error?'error':''}`;el.textContent=message;$('#toasts').append(el);setTimeout(()=>el.remove(),error?10000:5500);}
function busy(value){state.applying=value;$('#review-button').disabled=value;$('#discard-button').disabled=value;}
function closeMenu(){$('#sidebar').classList.remove('open');$('#scrim').classList.remove('open');}
function markConnection(message,online=true){$('#connection').innerHTML=`<span class="status-dot ${online?'':'update-pulse'}"></span>${h(message)}`;}
function showLogin(message=''){state.authenticated=false;$('#login-overlay').hidden=false;$('#login-error').textContent=message;markConnection('Sign in required',false);}
async function authenticate(){
 if(!state.sid){showLogin();return false;}
 try{
  const session=await api('session','get',{keys:['username']});
  if(session.values?.username!=='admin')throw new Error('Please use the admin account.');
  state.authenticated=true;$('#login-overlay').hidden=true;return true;
 }catch(error){showLogin('Your session ended. Sign in to continue.');return false;}
}
$('#login-form').addEventListener('submit',async event=>{
 event.preventDefault();const form=event.target,button=form.querySelector('button');button.disabled=true;$('#login-error').textContent='';
 try{
  const result=await rpc('', 'session','login',{username:form.elements.username.value,password:form.elements.password.value,timeout:1800});
  if(!result.ubus_rpc_session)throw new Error('Incorrect username or password.');
  if(form.elements.username.value!=='admin')throw new Error('Use the local admin account.');
  state.sid=result.ubus_rpc_session;sessionStorage.setItem('orbit_sid',state.sid);form.elements.password.value='';
  if(await authenticate())await refresh(true);
 }catch(error){$('#login-error').textContent=error.code===6?'Incorrect username or password.':error.message;}
 finally{button.disabled=false;}
});

function field(config,section,option,label,{type='text',hint='',options=null,fallback='',wide=false,secret=false,min,max}={}){
 const id=`f-${config}-${section}-${option}`,change=draft.changes.get([config,section,option].join('/'));
 const value=secret?(change?.newValue||''):val(config,section,option,fallback);
 const attrs=`id="${h(id)}" data-config="${h(config)}" data-section="${h(section)}" data-option="${h(option)}" data-label="${h(label)}" data-default="${h(fallback)}" ${secret?'data-secret="1" autocomplete="new-password"':''} class="${change?'dirty':''}" ${min!==undefined?`min="${min}"`:''} ${max!==undefined?`max="${max}"`:''}`;
 let input;
 if(options){const choices=[...options];if(value!==''&&!choices.some(x=>String(Array.isArray(x)?x[0]:x)===String(value)))choices.unshift([value,`${value} (saved)`]);input=`<select ${attrs}>${choices.map(x=>{const [v,l]=Array.isArray(x)?x:[x,x];return `<option value="${h(v)}" ${String(value)===String(v)?'selected':''}>${h(l)}</option>`;}).join('')}</select>`;}
 else if(type==='list')input=`<textarea ${attrs} data-list="1" spellcheck="false">${h(list(value).join('\n'))}</textarea>`;
 else input=`<input ${attrs} type="${secret?'password':type}" value="${h(value)}" ${secret?'placeholder="Leave unchanged"':''}>`;
 return `<label class="field ${wide?'wide':''}" for="${h(id)}"><span>${h(label)}</span>${input}${hint?`<span class="field-hint">${hint}</span>`:''}<span class="field-error" id="${h(id)}-error">${h(change?.error||'')}</span></label>`;
}
function toggle(config,section,option,label,hint='',{inverted=false,fallback='0'}={}){
 const v=val(config,section,option,fallback),checked=inverted?String(v)!=='1':String(v)==='1';
 return `<div class="field-row"><div><h4>${h(label)}</h4>${hint?`<p>${hint}</p>`:''}</div><label class="toggle"><input type="checkbox" aria-label="${h(label)}" data-config="${h(config)}" data-section="${h(section)}" data-option="${h(option)}" data-label="${h(label)}" data-default="${h(fallback)}" ${inverted?'data-inverted="1"':''} ${checked?'checked':''}><span class="toggle-track"></span></label></div>`;
}
function updateDraftBar(){const count=draft.list().length;$('#change-bar').hidden=!count;$('#change-count').textContent=`${count} pending change${count===1?'':'s'}`;document.body.style.paddingBottom=count?'85px':'';}
function setChange(config,section,option,newValue,label){draft.set(config,section,option,cfg(config,section)[option],newValue,label);}
function base64(value){return btoa(String.fromCharCode(...new TextEncoder().encode(String(value))));}
// Encryption as written by the stock Wi-Fi page (encryption + sae). The mesh
// copy uses the IEEE 1905 auth-type bitmask (0x0020 WPA2, 0x0040 SAE).
const SECURITY={
 transition:{encryption:'psk2+ccmp',sae:'1',auth:'0x0060',label:'WPA2/WPA3-Personal (transition)'},
 psk2:{encryption:'psk2+ccmp',sae:'0',auth:'0x0020',label:'WPA2-Personal'},
 wpa3:{encryption:'ccmp',sae:'1',auth:'0x0040',label:'WPA3-Personal only'},
 mixed:{encryption:'psk-mixed+ccmp',sae:'0',auth:'0x0022',label:'WPA/WPA2-Personal (legacy)'},
 open:{encryption:'none',sae:'0',auth:'0x0001',label:'Open (no password)'}
};
const SHORT_SECURITY={transition:'WPA2/WPA3',psk2:'WPA2',wpa3:'WPA3',mixed:'WPA/WPA2',open:'Open'};
function securityOf(section,saved=false){
 const get=(o,f)=>saved?(cfg('wireless',section)[o]??f):val('wireless',section,o,f);
 const e=String(get('encryption','')),sae=String(get('sae','0'));
 if(e==='none')return 'open';if(/^psk-mixed/.test(e))return 'mixed';if(e==='ccmp'&&sae==='1')return 'wpa3';if(/psk2/.test(e))return sae==='1'?'transition':'psk2';return '';
}
function setSecurity(section,mode){
 const m=SECURITY[mode];if(!m)throw new Error('Unknown security mode.');
 const band=primary.includes(section)||guest.includes(section)?(primary.indexOf(section)===1||guest.indexOf(section)===1?'5 GHz':'2.4 GHz'):'';
 setChange('wireless',section,'encryption',m.encryption,`${band} security · encryption`);
 setChange('wireless',section,'sae',m.sae,`${band} security · WPA3 SAE`);
 const i=primary.indexOf(section);
 if(i>=0&&state.config.repacd&&cfg('repacd','MAPConfig')[`FHOverrideAuthType${i?'5G':'2G'}`]!==undefined)setChange('repacd','MAPConfig',`FHOverrideAuthType${i?'5G':'2G'}`,m.auth,`Mesh copy · ${band} auth type`);
 if(m.sae==='1'){const key=val('wireless',section,'key',cfg('wireless',section).key);if(key&&val('wireless',section,'sae_password')!==key)setChange('wireless',section,'sae_password',key,`${band} security · WPA3 password`);}
 if(guest.includes(section))try{syncGuest(section);}catch(error){toast(error.message,true);}
}
function securityField(section){
 const cur=securityOf(section),saved=cfg('wireless',section);
 const opts=Object.entries(SECURITY).map(([k,m])=>`<option value="${k}" ${k===cur?'selected':''}>${h(m.label)}</option>`).join('')+(cur?'':`<option value="" selected>${h(saved.encryption||'unknown')} (saved)</option>`);
 const dirty=draft.changes.has(`wireless/${section}/encryption`)||draft.changes.has(`wireless/${section}/sae`);
 const note=cur==='open'?'Anyone nearby can join and see unencrypted traffic.':cur==='wpa3'?'Older phones, laptops and smart-home devices may not connect.':cur==='transition'?'WPA3 for devices that support it, WPA2 for the rest.':cur==='mixed'?'Allows the outdated WPA (TKIP) protocol; use only for very old devices.':'';
 return `<label class="field"><span>Security</span><select class="security-select ${dirty?'dirty':''}" data-section="${h(section)}" aria-label="Security">${opts}</select><span class="field-hint">${h(note)}</span></label>`;
}
// Fields mirrored from 2.4 GHz to 5 GHz while both bands share one network.
const LINKED=new Set(['ssid','key','disabled','hidden','isolate','ieee80211r','rrm','SteeringDisabled','wps_pbc_enable','wmm','beamforming','maxsta','dtim_period']);
// Whether the saved bands already differ; drafts never change the link state.
const bandsDiffer=()=>['ssid','key'].some(o=>String(cfg('wireless',primary[0])[o]??'')!==String(cfg('wireless',primary[1])[o]??''))||securityOf(primary[0],true)!==securityOf(primary[1],true);
function linked(){return state.separateSSID===null?!bandsDiffer():!state.separateSSID;}
function mirrorToFive(option,value){
 if(!LINKED.has(option)||!linked())return;
 const five=primary[1],label=`5 GHz · same as 2.4 GHz`;
 if(value===undefined){draft.changes.delete(`wireless/${five}/${option}`);syncPrimary(five,option,undefined);return;}
 setChange('wireless',five,option,value,`${label} (${option})`);syncPrimary(five,option,value);
 if(option==='key'&&val('wireless',five,'sae','0')==='1')setChange('wireless',five,'sae_password',value,`${label} (WPA3 password)`);
}
function toggleSeparate(separate){
 state.separateSSID=separate;
 if(!separate&&(bandsDiffer()||['ssid','key'].some(o=>val('wireless',primary[0],o)!==val('wireless',primary[1],o))||securityOf(primary[0])!==securityOf(primary[1]))){
  // Joining the bands: 5 GHz takes the 2.4 GHz name, password and security.
  const two=cfg('wireless',primary[0]);
  for(const o of ['ssid','key'])if(val('wireless',primary[0],o,two[o])!==val('wireless',primary[1],o))mirrorToFive(o,val('wireless',primary[0],o,two[o]));
  if(securityOf(primary[0]))setSecurity(primary[1],securityOf(primary[0]));
  toast('5 GHz will use the 2.4 GHz name, password and security. Review to apply.');
 }
 updateDraftBar();render();
}
function syncPrimary(section,option,value){
 const i=primary.indexOf(section);if(i<0||!state.config.repacd)return;
 const suffix=i?'5G':'2G',map={ssid:`FHOverrideSSID${suffix}`,key:`FHOverrideKey${suffix}`,hidden:`FHOverrideHidden${suffix}`,isolate:`FHOverrideIsolate${suffix}`,ieee80211r:`FHOverrideIeee80211r${suffix}`,disabled:`FHOverrideEnabled${suffix}`};
 if(!map[option])return;
 if(value===undefined){draft.changes.delete(`repacd/MAPConfig/${map[option]}`);return;}
 const v=['ssid','key'].includes(option)?base64(value):option==='disabled'?(value==='1'?'0':'1'):value;
 setChange('repacd','MAPConfig',map[option],v,`Mesh copy · ${i?'5':'2.4'} GHz ${option}`);
 const row=draft.changes.get(`repacd/MAPConfig/${map[option]}`);if(row&&option==='key')row.secret=true;
}
function syncGuest(section){
 const i=guest.indexOf(section);if(i<0||!state.config.repacd)return;
 const option=i?'AdditionalFHOverride5G':'AdditionalFHOverride2G';
 const original=cfg('repacd','MAPConfig')[option];if(original===undefined)return;
 const w=cfg('wireless',section),get=o=>val('wireless',section,o,w[o]);
 const settings=Object.fromEntries(['network','disabled','hidden','isolate','ssid','key','ieee80211r'].map(o=>[o,get(o)]));
 settings.auth=SECURITY[securityOf(section)]?.auth;
 setChange('repacd','MAPConfig',option,guestOverride(original,settings,w.ssid),`Mesh copy · ${i?'5':'2.4'} GHz extra SSID`);
 const row=draft.changes.get(`repacd/MAPConfig/${option}`);if(row)row.secret=true;
}
$('#page-actions').addEventListener('input',event=>{if(event.target.id==='client-search'){state.search=event.target.value;const reset=()=>{for(const k in tableSeq)delete tableSeq[k];};const t=$('#client-table');if(t){reset();t.innerHTML=clientTable();}const w=$('#wired-table');if(w){reset();w.innerHTML=wiredTable();}if(state.page==='clients'&&['connections','wake'].includes(state.tabs.clients))render();}});
$('#page').addEventListener('input',event=>{
 const el=event.target;
 if(!el.dataset.config||el.tagName==='SELECT'||el.type==='checkbox')return;
 handleField(el);
});
$('#page').addEventListener('change',event=>{
 const el=event.target;if(el.dataset.config)handleField(el);
 if(el.classList.contains('security-select')&&el.value){
  if(state.pending){toast('Finish the confirmation window first.',true);render();return;}
  setSecurity(el.dataset.section,el.value);if(el.dataset.section===primary[0]&&linked())setSecurity(primary[1],el.value);
  updateDraftBar();render();
 }
 if(el.id==='separate-ssid'){toggleSeparate(el.checked);return;}
 if(el.id==='ab-stats-toggle'){backend('adblock_stats_set',{on:el.checked},20000).then(r=>{state.data.abStats=r;state.abStatsTime=Date.now();render();toast(el.checked?'Statistics on. DNS restarts briefly to start logging.':'Statistics off.');}).catch(error=>{toast(error.message,true);render();});return;}
 if(el.id==='ts-autostart'){backend('tailscale_autostart',{on:el.checked}).then(()=>{toast(el.checked?'Tailscale will start at boot.':'Tailscale will not start at boot.');loadTailscale();}).catch(error=>{toast(error.message,true);loadTailscale();});return;}
 if(el.id==='traffic-port'){state.port=el.value;render();}
 if(el.id==='rec-dev'||el.id==='rec-res'){state.rec[el.id==='rec-dev'?'dev':'res']=el.id==='rec-res'?Number(el.value):el.value;state.rec.error='';render();}
 if(el.id==='history-sensor'){state.sensor=el.value;refreshHistory();}
});
function handleField(el){
 const {config,section,option,label}=el.dataset;
 let value=el.type==='checkbox'?(el.checked?'1':'0'):el.dataset.list?el.value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean):el.value;
 if(el.dataset.inverted)value=value==='1'?'0':'1';
 if(el.dataset.secret&&!value){draft.changes.delete([config,section,option].join('/'));if(option==='key'){draft.changes.delete([config,section,'sae_password'].join('/'));if(section===primary[0]&&linked()){draft.changes.delete(`wireless/${primary[1]}/key`);draft.changes.delete(`wireless/${primary[1]}/sae_password`);syncPrimary(primary[1],'key',undefined);}syncPrimary(section,option,cfg(config,section).key);if(guest.includes(section))syncGuest(section);}updateDraftBar();return;}
 if(cfg(config,section)[option]===undefined&&String(value)===el.dataset.default)value=undefined;
 setChange(config,section,option,value,label);
 if(config==='wireless'){
  if(/^wifi[01]$/.test(section)&&option==='bintval'){if(value===undefined)draft.changes.delete(`wireless/${section}/beacon_int`);else setChange('wireless',section,'beacon_int',value,`${label} · firmware copy`);}
  syncPrimary(section,option,value);
  if(option==='key'&&val(config,section,'sae','0')==='1')setChange(config,section,'sae_password',value,`${label} · WPA3`);
  if(section===primary[0])mirrorToFive(option,value);
  if(guest.includes(section))try{syncGuest(section);}catch(error){toast(error.message,true);}
 }
 const error=draft.changes.get([config,section,option].join('/'))?.error||'';
 const errorEl=document.getElementById(`${el.id}-error`);if(errorEl)errorEl.textContent=error;
 el.classList.toggle('dirty',draft.changes.has([config,section,option].join('/')));el.setAttribute('aria-invalid',error?'true':'false');updateDraftBar();
}

function topologyDevices(){return list(Object.values(state.data.topology||{})[0]?.legacy_devices);}
function gatewayIP(){return lan().route?.find(r=>r.mask===0)?.nexthop||'';}
function clients(){
 const neighbors=list(state.data.neighbors?.entries),leases=list(state.data.leases?.leases),topo=topologyDevices();
 const associated=['clients24','clients5'].flatMap((key,i)=>list(state.data[key]?.results).map(c=>({...c,bandLabel:i?'5 GHz':'2.4 GHz',ssid:cfg('wireless',primary[i]).ssid}))).concat(list(state.data.extraClients));
 return associated.map(c=>{
  const mac=c.mac?.toLowerCase(),neighbor=neighbors.find(x=>x.macaddr?.toLowerCase()===mac),lease=leases.find(x=>(x.mac||x.macaddr)?.toLowerCase()===mac),node=topo.find(x=>x.mac?.toLowerCase()===mac);
  return {...c,ip:neighbor?.ipaddr||lease?.ipaddr||lease?.ip||node?.ip||'',name:state.names[mac]||lease?.hostname||c.hostname||node?.hostname||'Wireless device',named:!!state.names[mac]};
 });
}
function wiredDevices(){return topologyDevices().filter(d=>/^eth/.test(d.connect_method||''));}
function quality(value){return value>=-55?'good':value>=-67?'fair':'poor';}
function signal(value){const level=value>=-50?4:value>=-60?3:value>=-70?2:1;return `<span class="signal ${quality(value)}" aria-label="${h(value)} dBm">${[1,2,3,4].map((x,i)=>`<i style="height:${4+i*3}px" class="${x<=level?'on':''}"></i>`).join('')}</span>`;}
function deviceCell(name,mac,ic='devices',extra=''){return `<div class="client-name"><span class="client-icon">${icon(ic)}</span><div>${h(name)}${extra}<small class="mono">${h(mac)}${privateMAC(mac)?' · private address':''}</small></div></div>`;}
const normMac=m=>String(m||'').toLowerCase();
const nameOf=mac=>state.names[normMac(mac)]||'';
// Client-facing VAPs only: the mesh backhaul (cfg0c3579, MapBSSType 64) and
// monitor/station interfaces are never filtered.
function filterVaps(){return entries('wireless').filter(([id,w])=>w['.type']==='wifi-iface'&&w.mode==='ap'&&id!=='cfg0c3579'&&String(w.MapBSSType)!=='64');}
function blockedMacs(){const set=new Set();for(const [id] of filterVaps()){if(val('wireless',id,'macfilter','')==='deny')list(val('wireless',id,'maclist',[])).forEach(m=>set.add(normMac(m)));}return [...set].sort();}
function allowListInUse(){return filterVaps().some(([id])=>val('wireless',id,'macfilter','')==='allow');}
function selfMac(){
 const ip=state.data.maintenance?.client;if(!ip)return '';
 const n=list(state.data.neighbors?.entries).find(x=>x.ipaddr===ip),t=topologyDevices().find(x=>x.ip===ip);
 return normMac(n?.macaddr||t?.mac||'');
}
function setBlocked(mac,block){
 mac=normMac(mac);
 if(!/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(mac))throw new Error('Enter a MAC address such as aa:bb:cc:dd:ee:ff.');
 if(allowListInUse())throw new Error('A Wi-Fi network uses an allow list. Blocking is unavailable until that list is removed in the stock dashboard.');
 if(block&&mac===selfMac())throw new Error('That is the device you are using now. Blocking it would cut you off from this dashboard.');
 for(const [id,w] of filterVaps()){
  const current=list(val('wireless',id,'maclist',[])).map(normMac),next=block?[...new Set([...current,mac])]:current.filter(m=>m!==mac);
  const band=w.device==='wifi1'?'5 GHz':'2.4 GHz',label=`${w.ssid||id} · ${band}`;
  setChange('wireless',id,'maclist',next.length?next:undefined,`Blocked devices · ${label}`);
  setChange('wireless',id,'macfilter',next.length?'deny':(cfg('wireless',id).macfilter==='deny'?undefined:cfg('wireless',id).macfilter),`Block list mode · ${label}`);
 }
 updateDraftBar();
}
function blockedPanel(){
 const macs=blockedMacs(),cs=clients(),me=selfMac();
 return panel('Blocked devices','Blocked devices cannot join any of this access point’s Wi-Fi networks',(allowListInUse()?banner('A Wi-Fi network already uses an allow list, so Orbit leaves MAC filtering alone.',true):'')+table(['Device','MAC address',''],macs.map(m=>[h(nameOf(m)||cs.find(c=>normMac(c.mac)===m)?.name||'Unknown device'),`<span class="mono">${h(m)}</span>`,btn('Unblock','unblock','quiet compact',`data-mac="${h(m)}"`,'check')]),'No devices are blocked.')+`<div class="panel-body"><form id="block-form" class="form-inline"><input name="mac" aria-label="MAC address to block" placeholder="aa:bb:cc:dd:ee:ff" required maxlength="17"><button class="button" type="submit">${icon('lock')}<span>Add to draft</span></button></form><p class="mini-info">Blocking goes through the review draft and the 90-second rollback. It covers the main and extra Wi-Fi networks on both bands, not the mesh backhaul. A device that randomizes its MAC address can return with a new one.${me?` This browser’s device is <span class="mono">${h(me)}</span> and cannot be blocked here.`:''}</p></div>`,'','full','lock');
}
function clientTable(limit=0){
 let rows=clients().filter(c=>`${c.name} ${c.mac} ${c.ip} ${c.bandLabel} ${c.ssid}`.toLowerCase().includes(state.search.toLowerCase())).sort((a,b)=>(b.signal??-100)-(a.signal??-100));if(limit)rows=rows.slice(0,limit);
 return table(['Device','Address','Band','Signal','RX / TX link rate',...(limit?[]:['Connected','RX / TX traffic','Capabilities',''])],rows.map(c=>[
  deviceCell(c.name,c.mac),c.ip?`<span class="mono">${h(c.ip)}</span>`:'<span class="muted">Unknown</span>',`${badge(c.bandLabel,c.bandLabel==='5 GHz'?'blue':'')}<small>${h(c.ssid||'')}</small>`,`<div class="form-inline signal-cell">${signal(c.signal)}<span>${h(c.signal)} dBm</span></div>`,`${((c.rx?.rate||0)/1000).toFixed(0)} / ${((c.tx?.rate||0)/1000).toFixed(0)} Mbps`,...(limit?[]:[duration(c.connected_time),`${bytes(c.rx?.bytes)} / ${bytes(c.tx?.bytes)}`,h([c.rx?.he||c.tx?.he?'Wi-Fi 6':c.rx?.vht||c.tx?.vht?'Wi-Fi 5':'Wi-Fi 4',c.sta_cap?.['11k']?'11k':'',c.sta_cap?.['11v']?'11v':'',c.sta_cap?.['11r']?'11r':''].filter(Boolean).join(' · ')),rowActions(c.mac,true)])
 ]),'No Wi-Fi clients are reported on the active client SSIDs.');
}
function rowActions(mac,wifi){
 const blocked=blockedMacs().includes(normMac(mac)),self=normMac(mac)===selfMac();
 return `<div class="rules-actions">${btn('Rename','rename','quiet compact',`data-mac="${h(mac)}"`)}${wifi?blocked?btn('Unblock','unblock','quiet compact',`data-mac="${h(mac)}"`):self?`<span class="pill neutral" title="The device you are using now">This device</span>`:btn('Block','block','danger compact',`data-mac="${h(mac)}"`):''}</div>`;
}
function wiredTable(){
 const gw=gatewayIP(),gwPort=wiredDevices().find(d=>d.ip&&d.ip===gw)?.connect_method;
 return table(['Device','Address','Port',''],wiredDevices().filter(d=>`${d.hostname} ${d.mac} ${d.ip} ${d.connect_method}`.toLowerCase().includes(state.search.toLowerCase())).map(d=>[deviceCell(nameOf(d.mac)||d.hostname||(d.ip&&d.ip===gw?'Upstream gateway':'Wired device'),d.mac,d.ip&&d.ip===gw?'globe':'ethernet'),d.ip?`<span class="mono">${h(d.ip)}</span>${list(d.ipv6).length?`<small>+ ${list(d.ipv6).length} IPv6</small>`:''}`:'<span class="muted">No IPv4 seen</span>',`${badge(d.connect_method,'neutral')}<small>${d.connect_method===gwPort?'Uplink side':'LAN side'}</small>`,rowActions(d.mac,false)]),'No wired devices are reported behind this access point.');
}
function trafficGraph(){
 const history=state.history,series=['rx','tx'].map(k=>({name:k==='rx'?'Received by AP':'Sent by AP',values:history.map(x=>x.ports[state.port]?.[k]??null)}));
 const latest=history.at(-1)?.ports[state.port]||{};
 return `<div class="chart-summary"><div><small>Received</small><strong class="down">${bytes(latest.rx,true)}</strong></div><div><small>Sent</small><strong class="up">${bytes(latest.tx,true)}</strong></div></div>${svgChart(series,{format:v=>bytes(v,true)})}<div class="legend-meta"><span>${history.length>1?`${duration((history.at(-1).time-history[0].time)/1000)} of samples`:'Waiting for a second sample'}</span><span>Every 15 seconds</span></div><p class="mini-info">${state.port==='br-lan'?'Hardware offload can bypass bridge counters. ':''}Directions are from the access point’s side; this is not an Internet speed test.</p>`;
}
const portSelect=()=>`<select id="traffic-port" aria-label="Traffic interface" class="table-filter">${['eth0','eth1','br-lan'].map(x=>`<option ${state.port===x?'selected':''}>${x}</option>`).join('')}</select>`;
function temperaturePanel(){return `<div class="sensor-grid">${sensors().map(s=>`<div class="sensor-card ${s.value>=85?'hot':''}"><p>${h(sensorNames[s.description]||s.description)}</p><div class="temp-value">${s.value}<span>°C</span></div><div class="thermal"><i style="width:${Math.max(4,Math.min(100,s.value))}%"></i></div><small>Min ${h(s.minValue)}° · Max ${h(s.maxValue)}°</small></div>`).join('')}</div><p class="mini-info">Chip temperatures, updated about once a minute.</p>`;}
const width=mode=>{const n=String(mode||'').match(/\d+/)?.[0];return n?`${n} MHz`:'—';};
// EasyMesh Data Elements (data_repo.data_element): radio airtime and the
// firmware's own periodic channel scan, found with REA in libdata_element.so.
function meshRadios(){
 const dev=list(state.data.dataElements?.data)[0]?.['wfa-dataelements:Network']?.DeviceList?.[0];
 const out={};
 for(const r of list(dev?.RadioList)){
  const op=list(r.CurrentOperatingClasses)[0]||{},band=Number(op.Class)>=115?5:2.4;
  const scan=[],seen=new Set();let scanned='';
  for(const sr of list(r.ScanResultList))for(const oc of list(sr.OpClassScanList))for(const c of list(oc.ChannelScanList)){
   if(seen.has(c.Channel))continue;seen.add(c.Channel);scan.push({channel:Number(c.Channel),util:Number(c.Utilization),neighbors:Number(c.NumberOfNeighbors)||0});scanned=c.TimeStamp||scanned;
  }
  scan.sort((a,b)=>a.channel-b.channel);
  out[band]={util:Number.isFinite(Number(r.Utilization))?Number(r.Utilization):null,channel:Number(op.Channel),scan,scanned};
 }
 return out;
}
const busyKind=u=>u>=60?'danger':u>=30?'warn':'';
function airtimeMeter(u){if(u===null||u===undefined)return '';return `<span class="airtime ${busyKind(u)}" title="Share of airtime the channel is busy"><i style="width:${Math.max(2,Math.min(100,u))}%"></i></span><span class="airtime-label">${h(u)}% busy</span>`;}
function channelLoadPanel(i){
 const m=meshRadios()[i?5:2.4],r=state.data[i?'radio5':'radio24']||{},own=Number(r.channel)||m?.channel;
 if(!m||!m.scan.length)return panel(`${i?'5':'2.4'} GHz channel load`,'From the firmware’s background scan',`<div class="empty-state">${icon('info')}<span>The firmware has not reported a channel scan yet.</span></div>`,'','','activity');
 const bars=`<div class="channel-bars load-bars" role="img" aria-label="Channel utilization">${m.scan.map(c=>`<div class="channel-bar ${c.channel===own?'own':''}" title="Channel ${c.channel}: ${c.util}% busy${c.neighbors?`, ${c.neighbors} networks`:''}"><span class="bar-wrap"><span class="bar ${busyKind(c.util)}" style="height:${Math.max(3,c.util)}%"></span></span><small>${c.channel}</small></div>`).join('')}</div><div class="legend-meta"><span><i class="legend-dot own"></i>Your channel</span><span>Busy airtime per channel${m.scanned?` · scanned ${h(new Date(m.scanned).toLocaleTimeString())}`:''}</span></div>`;
 let advice='';
 if(!i){const allowed=allowedChannels(0),cands=m.scan.filter(c=>[1,6,11].includes(c.channel)&&allowed.includes(c.channel));
  if(cands.length){const cur=cands.find(c=>c.channel===own),best=cands.reduce((a,b)=>b.util<a.util-3?b:a,cur||cands[0]);
   advice=best.channel===own?`<div class="advice good">${icon('check')}<span>Channel ${own} is already the least busy of 1, 6 and 11 (${best.util}%).</span></div>`:`<div class="advice">${icon('info')}<span>Channel ${best.channel} is ${best.util}% busy, against ${cur?cur.util+'%':'unknown'} on channel ${own}.${cfg('ezmesh','MultiAP').EnableChannelSelection==='1'?' The mesh controller can still override manual channels.':''}</span>${btn(`Use channel ${best.channel}`,'use-channel','compact',`data-channel="${best.channel}"`)}</div>`;}}
 return panel(`${i?'5':'2.4'} GHz channel load`,`Your radio: channel ${h(own||'—')}, ${m.util??'—'}% busy now`,bars+advice,'','','activity');
}
function radioStrip(s,i){
 const r=state.data[i?'radio5':'radio24']||{},up=state.data.radios?.[`wifi${i}`]?.up,count=clients().filter(c=>c.bandLabel===(i?'5 GHz':'2.4 GHz')).length;
 return `<div class="radio-strip"><span class="radio-badge ${i?'blue':''}">${icon('wifi')}<b>${i?'5':'2.4'}</b></span><div><h4>${h(cfg('wireless',s).ssid||'—')}</h4><p>Channel ${h(r.channel||'—')} · ${width(r.htmode)} · ${h(r.txpower??'—')} dBm · ${count} client${count===1?'':'s'}</p><div class="airtime-row">${airtimeMeter(meshRadios()[i?5:2.4]?.util)}</div></div>${badge(up?'Active':'Down',up?'':'neutral')}</div>`;
}
function overview(){
 const info=state.data.info||{},mem=info.memory||{},used=mem.total?100*(mem.total-(mem.available??mem.free))/mem.total:0,cpu=sensors().find(s=>s.description==='A53SS'),ip=address(),cs=clients(),wired=wiredDevices().filter(d=>d.ip!==gatewayIP()&&d.ip);
 const stat=(name,value,unit,note,ic,progress)=>`<div class="stat-card"><div class="stat-top"><span class="stat-icon">${icon(ic)}</span>${name}</div><div class="stat-value">${value}<span class="stat-unit">${unit}</span></div><div class="stat-note">${note}</div>${progress!==undefined?`<div class="progress-track"><div class="progress-fill" style="width:${Math.min(100,progress)}%"></div></div>`:''}</div>`;
 const gateway=gatewayIP()||'—',uplink=['eth0','eth1'].find(p=>state.data[p]?.carrier);
 return `<div class="stats-grid">${stat('Wireless clients',cs.length,cs.length===1?'device':'devices',`${cs.filter(c=>c.bandLabel==='2.4 GHz').length} on 2.4 GHz · ${cs.filter(c=>c.bandLabel==='5 GHz').length} on 5 GHz${wired.length?` · ${wired.length} wired`:''}`,'users')}${stat('CPU temperature',cpu?.value??'—','°C',state.cpu===null?'Measuring CPU load…':`CPU load ${state.cpu.toFixed(0)}%`,'thermometer')}${stat('Memory in use',used.toFixed(0),'%',`${bytes(mem.available)} free of ${bytes(mem.total)}`,'memory',used)}${stat('Uptime',info.uptime===undefined?'—':duration(info.uptime),'',`Last restart: ${h([info.rebootReason,info.rebootSubReason].filter(Boolean).join(' / ')||'Unknown')}`,'clock')}</div>
 <div class="grid-main">${panel('Traffic','Live counters on the selected port',trafficGraph(),portSelect(),'','activity')}${panel('Access point','Bridges Wi-Fi into your upstream network',`<div class="network-map"><div class="map-node"><span class="map-symbol">${icon('globe')}</span>Gateway<small>${h(gateway)}</small></div><span class="map-line"><i></i></span><div class="map-node center"><span class="map-symbol">${icon('router')}</span>AX3000C<small>${h(ip)}</small></div><span class="map-line"><i></i></span><div class="map-node"><span class="map-symbol">${icon('devices')}</span>Devices<small>${cs.length} Wi-Fi${wired.length?` · ${wired.length} wired`:''}</small></div></div><div class="detail-list">${detail('Firmware',h(firmware()))}${detail('Uplink',uplink?`${h(uplink)} · ${h(linkSpeed(state.data[uplink]))}`:'No link')}${detail('Operating mode',h(cfg('repacd','repacd').Role||'Access point'))}${detail('Tracked connections',state.data.conntrack?`${h(state.data.conntrack.count)} of ${h(state.data.conntrack.limit)}`:'—')}</div>`,badge('LOCAL'),'','router')}</div>
 <div class="two-col">${panel('Radios','Live state of both bands',primary.map(radioStrip).join(''),link('Manage Wi-Fi','#wifi'),'','wifi')}${panel('Temperatures','Current chip readings',temperaturePanel(),'','','thermometer')}</div>
 ${panel('Clients','Strongest signals first',clientTable(5),link(`See all ${cs.length}`,'#clients'),'full','devices')}`;
}
function radioSettings(i){
 const section=`wifi${i}`,w=cfg('wireless',section),b=i?'5':'2.4',blocked=new Set(String(cfg('wireless',primary[i]).channel_block_list||'').split(/[,\s]+/)),channels=list(state.data[i?'channels5':'channels24']?.results).filter(c=>!c.restricted&&!blocked.has(String(c.channel)));
 return panel(`${b} GHz radio`,'Channel and width changes briefly interrupt this band.',`<div class="form-grid">${field('wireless',section,'channel','Channel',{options:[['auto','Automatic'],...channels.map(c=>[String(c.channel),`Channel ${c.channel}${i&&c.channel>=52&&c.channel<=144?' · DFS':''}`])]})}${field('wireless',section,'htmode','Channel width',{options:(i?[20,40,80,160]:[20,40]).map(n=>[`HT${n}`,`${n} MHz`])})}${field('wireless',section,'txpower','Transmit power',{options:[['','Firmware default'],...list(state.data[i?'powers5':'powers24']?.results).map(x=>[String(x.dbm*100),`${x.dbm} dBm · ${x.mw} mW`])],hint:''})}${field('wireless',section,'bintval','Beacon interval (TU)',{type:'number',fallback:'100',min:40,max:1000,hint:'100 TU is about 102 ms.'})}</div><p class="mini-info">Regulatory profile: ${h(w.country||'firmware default')}. DFS channels can need a radar scan before becoming available. The 5 GHz radio also carries mesh backhaul traffic.</p>${radioAdvanced(i)}`,badge(width(state.data[i?'radio5':'radio24']?.htmode||w.htmode)),'','wifi');
}
function ssidSettings(section,i,isGuest=false,both=false){
 const w=cfg('wireless',section);if(!w['.type'])return banner('This firmware no longer has the expected SSID section. Refresh before editing.',true);
 return panel(both?'Wi-Fi network · 2.4 and 5 GHz':`${i?'5':'2.4'} GHz ${isGuest?'extra SSID':'network'}`,both?'One name, password and security for both bands':`Saved security: ${h(SECURITY[securityOf(section)]?.label||w.encryption||'—')}`,`${toggle('wireless',section,'disabled','Network enabled','',{inverted:true})}<div class="form-grid" style="margin-top:18px">${field('wireless',section,'ssid','Network name (SSID)')}${securityField(section)}${field('wireless',section,'key','New Wi-Fi password',{secret:true,hint:'Leave blank to keep the current password.'})}${w.key?`<div class="key-row wide"><span class="muted">Current password</span><span class="mono key-value">${state.revealed.has(section)?h(w.key):'••••••••••'}</span>${btn(state.revealed.has(section)?'Hide':'Show','reveal-key','quiet compact',`data-section="${h(section)}"`,'eye')}${btn('Copy','copy-key','quiet compact',`data-section="${h(section)}"`)}</div>`:''}${field('wireless',section,'maxsta','Maximum clients',{type:'number',fallback:'0',hint:'0 uses the firmware default.',min:0,max:512})}${field('wireless',section,'dtim_period','DTIM period',{type:'number',fallback:'1',min:1,max:255})}</div><div class="section-label">Visibility & roaming</div>${toggle('wireless',section,'hidden','Hide network name','Hiding the SSID does not provide encryption.')}${toggle('wireless',section,'isolate','Wireless client isolation','Separates wireless clients on this virtual interface; LAN routing is a separate policy.')}${toggle('wireless',section,'ieee80211r','Fast roaming · 802.11r','Older clients can be incompatible. Main SSIDs share mobility domain A1A1.')}${toggle('wireless',section,'rrm','Neighbor reports · 802.11k','Helps compatible clients discover nearby access points.')}${toggle('wireless',section,'SteeringDisabled','Allow band steering','Actual steering depends on the mesh controller and client support.',{inverted:true})}${toggle('wireless',section,'wps_pbc_enable','WPS push button','Allow push-button WPS pairing.')}${toggle('wireless',section,'wmm','Wi-Fi multimedia · WMM','Keep enabled for modern high-throughput Wi-Fi.',{fallback:'1'})}${toggle('wireless',section,'beamforming','Beamforming','Focus the wireless signal toward connected devices.',{fallback:'1'})}`,(isGuest?badge(w.network==='orbitguest'?'Isolated subnet':'Shared LAN',w.network!=='orbitguest'?'warn':''):badge(SHORT_SECURITY[securityOf(section)]||String(val('wireless',section,'encryption','')||'Unknown'),securityOf(section)==='open'?'warn':'')),'',isGuest?'layers':'wifi');
}
function meshSettings(){
 if(!state.config.ezmesh||!state.config.repacd)return banner('Mesh configuration is unavailable to this session. Sign out and sign back in to load the owner permissions.',true);
 return banner('These settings belong to Qualcomm’s mesh controller. Changing discovery, steering or channel coordination can affect every mesh node. Use <strong>Restart mesh</strong> in Administration after keeping a change if the running controller has not reloaded it.',true)+
 `<div class="two-col">${panel('Mesh status','Topology and service status',`<div class="detail-list">${detail('Controller role',h(cfg('repacd','repacd').Role||'—'))}${state.data.easymesh?detail('EasyMesh',state.data.easymesh.MeshEnabled?badge(`${state.data.easymesh.MeshRole||'On'} · ${state.data.easymesh.MeshBand||''}`):badge('Off','neutral'))+detail('Backhaul network',h(state.data.easymesh.MeshBSS||'—')):''}${detail('Mesh engine',cfg('ezmesh','config').Enable==='1'?badge('Enabled'):badge('Disabled','neutral'))}${detail('Mesh protocol',`Multi-AP ${h(cfg('ezmesh','MultiAP').MapVersion||'—')}`)}${detail('Backhaul',h(cfg('wireless','cfg0c3579').device||'—')+' · hidden dedicated VAP')}${detail('Traffic separation',h(cfg('ezmesh','MultiAP').NumberOfVLANSupported||'0')+' VLANs advertised')}${detail('Services',['ezmesh','repacd','wsplcd'].map(n=>badge(`${n} ${serviceRunning(n)?'running':'stopped'}`,serviceRunning(n)?'':'neutral')).join(' '))}</div><p class="mini-info">Guest isolation applies to this access point only.</p>`,badge('QUALCOMM'),'','mesh')}${panel('Mesh behavior','Steering and channel coordination',`${toggle('ezmesh','config','DisableSteering','Controller client steering','Steer compatible clients between mesh nodes.',{inverted:true})}${toggle('ezmesh','hy','LoadBalancingSeamless','Seamless load balancing','Vendor mesh flow-balancing behavior.',{fallback:'1'})}${toggle('ezmesh','MultiAP','EnableTopologyOpt','Topology optimization','Allow the controller to optimize mesh links.',{fallback:'1'})}${toggle('ezmesh','MultiAP','EnableChannelSelection','Controller channel selection','When enabled, the mesh controller can override manual radio channels.')}${toggle('repacd','repacd','disable_sync','Synchronize mesh configuration','A controller can propagate Wi-Fi settings to other nodes.',{inverted:true,fallback:'1'})}${toggle('ezmesh','config','ezmeshlog','Mesh debug log','Extra logging can increase memory use.')}`,'','','sliders')}</div>`;
}
function scanSecurity(n){const e=n.encryption||{};if(!e.enabled)return 'Open';const a=list(e.authentication),w=list(e.wpa);if(a.includes('sae'))return a.includes('psk')?'WPA2/WPA3':'WPA3';return w.length>1?w.map(v=>v===1?'WPA':`WPA${v}`).join('/'):`WPA${w[0]===1?'':w[0]||''}`;}
function scanWidth(n){const v=n.vht_operation?.channel_width;if(v&&v>40)return `${v===8080?'80+80':v} MHz`;return n.ht_operation?.channel_width===2040?'40 MHz':'20 MHz';}
function allowedChannels(i){const blocked=new Set(String(cfg('wireless',primary[i]).channel_block_list||'').split(/[,\s]+/));return list(state.data[i?'channels5':'channels24']?.results).filter(c=>!c.restricted&&!blocked.has(String(c.channel))).map(c=>c.channel);}
// Overlap-weighted 2.4 GHz load: a strong network on a neighbouring channel
// still costs airtime, a faint one far away barely does.
function channelLoad(results,channel,span){return results.reduce((sum,n)=>Math.abs(n.channel-channel)<span?sum+Math.max(.15,Math.min(1.4,((n.signal??-90)+100)/45)):sum,0);}
function nearbyBand(i){
 const scan=state.scan[i],r=state.data[i?'radio5':'radio24']||{},own=Number(r.channel),ours=new Set(entries('wireless').map(([,w])=>w.ssid).filter(Boolean));
 const head=`${scan?`<span class="muted small">${scan.results.length} networks · ${new Date(scan.time).toLocaleTimeString()}</span>`:''}${btn(scan?'Scan again':'Scan',`scan`,'quiet compact',`data-band="${i}" ${state.scanning!==null?'disabled':''}`,'radar')}`;
 if(!scan)return panel(`${i?'5':'2.4'} GHz nearby`,`Your radio is on channel ${h(r.channel||'—')} · ${width(r.htmode)}`,state.scanning===i?'<div class="loading-state"><span class="spinner"></span>Scanning nearby networks…</div>':`<div class="empty-state">${icon('radar')}<span>Scan to see which channels nearby networks use.</span></div>`,head,'','radar');
 const results=[...scan.results].sort((a,b)=>(b.signal??-100)-(a.signal??-100));
 const chans=i?[...new Set([...results.map(n=>n.channel),own].filter(Boolean))].sort((a,b)=>a-b):[1,2,3,4,5,6,7,8,9,10,11,12,13];
 const load=c=>i?results.filter(n=>n.channel===c).length:channelLoad(results,c,5),max=Math.max(1,...chans.map(load));
 const bars=`<div class="channel-bars" role="img" aria-label="Nearby networks by channel">${chans.map(c=>`<div class="channel-bar ${c===own?'own':''}" title="Channel ${c}"><span class="bar-wrap"><span class="bar" style="height:${Math.max(3,load(c)/max*100)}%"></span></span><small>${c}</small></div>`).join('')}</div><div class="legend-meta"><span><i class="legend-dot own"></i>Your channel</span><span>${i?'Networks per channel':'Overlap-weighted load'}</span></div>`;
 let advice='';
 if(!i){const candidates=[1,6,11].filter(c=>allowedChannels(0).includes(c));if(candidates.length){const best=candidates.reduce((a,b)=>channelLoad(results,b,5)<channelLoad(results,a,5)-0.05?b:a,candidates.includes(own)?own:candidates[0]);advice=best===own?`<div class="advice good">${icon('check')}<span>Channel ${own} is already the least busy of 1, 6 and 11.</span></div>`:`<div class="advice">${icon('info')}<span>Channel ${best} looks least busy of 1, 6 and 11.${cfg('ezmesh','MultiAP').EnableChannelSelection==='1'?' The mesh controller can still override manual channels.':''}</span>${btn(`Use channel ${best}`,'use-channel','compact',`data-channel="${best}"`)}</div>`;}}
 const rows=results.map(n=>[`<div>${n.ssid?h(n.ssid):'<span class="muted">Hidden network</span>'}${ours.has(n.ssid)?` ${badge('Yours')}`:''}<small class="mono">${h(n.bssid)}</small></div>`,h(n.channel),`<div class="form-inline signal-cell">${signal(n.signal)}<span>${h(n.signal)} dBm</span></div>`,h(scanWidth(n)),badge(scanSecurity(n),scanSecurity(n)==='Open'?'warn':'neutral')]);
 return panel(`${i?'5':'2.4'} GHz nearby`,`Your radio is on channel ${h(r.channel||'—')} · ${width(r.htmode)}`,bars+advice+`<div class="section-label">${rows.length>15?`15 strongest of ${rows.length}`:'All networks'}</div>${table(['Network','Channel','Signal','Width','Security'],rows.slice(0,15),'No networks were reported.')}`,head,'','radar');
}
function pageTabs(page,tabs){
 const cur=tabs.some(([id])=>id===state.tabs[page])?state.tabs[page]:tabs[0][0];state.tabs[page]=cur;
 return {cur,bar:`<div class="tabs" role="tablist">${tabs.map(([id,title,ic,count])=>`<button class="tab ${id===cur?'active':''}" role="tab" aria-selected="${id===cur}" data-action="page-tab" data-page="${page}" data-tab="${id}">${icon(ic)}<span>${title}</span>${count!==undefined?`<span class="tab-count">${count}</span>`:''}</button>`).join('')}</div>`};
}
const PROTO={1:'ICMP',2:'IGMP',6:'TCP',17:'UDP',58:'ICMPv6'};
const SERVICE={53:'DNS',80:'HTTP',123:'NTP',443:'HTTPS',853:'DNS over TLS',993:'IMAPS',1900:'SSDP',3478:'STUN',5222:'XMPP',5228:'Google push',5353:'mDNS',8080:'HTTP alt',8443:'HTTPS alt'};
const shortIP=ip=>String(ip||'').replace(/(^|:)0{1,3}(?=[0-9a-f])/gi,'$1').replace(/(:0)+:/,'::');
function deviceLabel(ip){
 if(!ip)return 'Unknown';if(ip===address())return 'This access point';if(ip===gatewayIP())return 'Upstream gateway';
 const c=clients().find(x=>x.ip===ip);if(c)return c.name;
 // The topology service also lists each device's IPv6 addresses.
 const t=topologyDevices().find(x=>x.ip===ip||list(x.ipv6).some(a=>shortIP(a).toLowerCase()===shortIP(ip).toLowerCase()));
 if(t){const w=clients().find(x=>normMac(x.mac)===normMac(t.mac));return nameOf(t.mac)||w?.name||(/^eth/.test(t.connect_method||'')?'Wired device':'Wireless device');}
 return '';
}
// Global IPv6 clients share the LAN's /64 with the access point's own addresses.
const v6prefix=ip=>{const full=shortIP(ip).toLowerCase();if(!full.includes(':'))return '';const [head]=full.split('::');return head.split(':').slice(0,4).join(':');};
const lanPrefixes=()=>new Set(list(Object.values(state.data.topology||{})[0]?.ipv6).map(v6prefix).filter(x=>x.split(':').length===4));
const isLocal=ip=>/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip)||/^fe80:/i.test(ip)||lanPrefixes().has(v6prefix(ip))||!!deviceLabel(ip);
function connectionGroups(){
 const groups=new Map();
 for(const e of list(state.data.conntrackTable?.entries)){
  // Count each flow once, under the local end (the source when both are local).
  const local=isLocal(e.src)||!isLocal(e.dst)?e.src:e.dst,remote=local===e.src?e.dst:e.src,port=local===e.src?e.dport:e.sport;
  const g=groups.get(local)||{ip:local,count:0,bytes:0,remotes:new Map()};
  g.count++;g.bytes+=(Number(e.rx_bytes)||0)+(Number(e.tx_bytes)||0);
  const key=`${shortIP(remote)} · ${SERVICE[port]||`${PROTO[e.protocol]||'IP'} ${port||''}`.trim()}`;g.remotes.set(key,(g.remotes.get(key)||0)+(Number(e.rx_bytes)||0)+(Number(e.tx_bytes)||0));
  groups.set(local,g);
 }
 return [...groups.values()].sort((a,b)=>b.bytes-a.bytes);
}
async function loadConnections(){
 if(state.connLoading)return;state.connLoading=true;if(state.page==='clients')render();
 try{state.data.conntrackTable=await api('oui.network','conntrack_table',{},20000);state.connTime=Date.now();}
 catch(error){toast(`Could not read connections: ${error.message}`,true);}
 finally{state.connLoading=false;if(state.page==='clients')render();}
}
function connectionsPanel(){
 if(!state.data.conntrackTable&&!state.connLoading)setTimeout(loadConnections,0);
 const groups=connectionGroups(),total=list(state.data.conntrackTable?.entries).length,filter=state.search.toLowerCase();
 const rows=groups.filter(g=>`${g.ip} ${deviceLabel(g.ip)}`.toLowerCase().includes(filter)).slice(0,40).map(g=>{
  const top=[...g.remotes.entries()].sort((a,b)=>b[1]-a[1]).slice(0,3).map(([k,v])=>`<small class="mono">${h(k)} · ${bytes(v)}</small>`).join('');
  return [`<div class="client-name"><span class="client-icon">${icon(g.ip===address()?'router':'devices')}</span><div>${h(deviceLabel(g.ip)||'Device')}<small class="mono">${h(shortIP(g.ip))}</small></div></div>`,h(g.count),bytes(g.bytes),`<div class="remotes">${top||'—'}</div>`];
 });
 const head=`${state.connTime?`<span class="muted small">${total} connections · ${new Date(state.connTime).toLocaleTimeString()}</span>`:''}${btn(state.connLoading?'Reading…':'Refresh','conn-refresh','quiet compact',state.connLoading?'disabled':'','refresh')}`;
 return panel('Active connections','Flows the access point is tracking, grouped by the local device',state.connLoading&&!total?'<div class="loading-state"><span class="spinner"></span>Reading the connection table…</div>':table(['Device','Connections','Traffic','Top destinations'],rows,'No connections are being tracked.')+`<p class="mini-info panel-note">Traffic is counted per connection since it started; hardware offload can delay these counters. Destinations are addresses, not names.</p>`,head,'full','activity');
}
function clientsView(){
 const t=pageTabs('clients',[['wifi','Wi-Fi','wifi',clients().length],['wired','Wired','ethernet',wiredDevices().length],['blocked','Blocked','lock',blockedMacs().length],['connections','Connections','activity'],['wake','Wake','power']]);
 return t.bar+(t.cur==='wake'?wakePanel():t.cur==='connections'?connectionsPanel():t.cur==='blocked'?blockedPanel():t.cur==='wifi'?panel('Wireless clients','Link rate is the negotiated PHY rate, not application throughput. RX/TX are from the access point’s side.',`<div id="client-table">${clientTable()}</div>`,'','full','wifi'):panel('Wired devices','Seen behind the Ethernet ports by the mesh topology service',`<div id="wired-table">${wiredTable()}</div>`,'','full','ethernet'))+banner('Names and addresses come from the access point’s neighbor, lease and topology tables. Your upstream router may know more.');
}
function wifi(){
 const tabs=[['primary','Networks','wifi'],['radios','Radios','sliders'],['guest','Guest & extra SSIDs','layers'],['mesh','Mesh','mesh'],['nearby','Nearby networks','radar']];
 let content='';
 if(state.wifiTab==='primary'){
  const one=linked();
  content=banner('Changes collect in a draft. Applying Wi-Fi changes can disconnect this device; reconnect and choose <strong>Keep changes</strong> within 90 seconds.')+
   `<div class="panel separate-switch"><div class="panel-body field-row"><div><h4>Use separate names for 2.4 and 5 GHz</h4><p>${one?'Both bands share one network, so phones can move between them and the mesh can steer them.':'Each band has its own name, password and security. Band steering cannot move devices between different names.'}</p></div><label class="toggle"><input type="checkbox" id="separate-ssid" aria-label="Use separate names for 2.4 and 5 GHz" ${one?'':'checked'} ${state.pending?'disabled':''}><span class="toggle-track"></span></label></div></div>`+
   (one?ssidSettings(primary[0],0,false,true):`<div class="two-col">${primary.map((s,i)=>ssidSettings(s,i)).join('')}</div>`);
 }
 if(state.wifiTab==='radios')content=`<div class="two-col">${[0,1].map(radioSettings).join('')}</div>`+bothRadios();
 if(state.wifiTab==='guest'){
  const isolated=!!cfg('network','orbitguest')['.type'];
  content=banner('Extra SSIDs share your main LAN unless moved to an isolated guest network. Wireless client isolation alone does not block access to wired devices.',true)+
   panel('Isolated guest network',isolated?'A guest bridge is configured. Verify guest connectivity before trusting isolation.':'A local IPv4 guest network on 192.168.50.0/24',`<p class="mini-info first">Creates a separate network with DHCP, DNS and Internet access. Blocks access to the access point and private networks. Guest IPv6 is disabled.</p>${banner('Experimental and not yet verified with connected guests. Applying it restarts every Wi-Fi network and the mesh services, so expect a short drop on the main network.',true)}${isolated?`<div class="detail-list">${detail('Guest gateway',h(cfg('network','orbitguest').ipaddr))}${detail('Guest IPv6',badge('Disabled','neutral'))}</div><div class="modal-actions start">${btn('Remove guest network','guest-remove','danger','','x')}</div>`:`<div class="modal-actions start">${btn('Prepare guest network','guest-plan','primary','','layers')}</div>`}<p class="mini-info">Then set passwords, enable the guest SSIDs and review the changes.</p>`,'','','layers')+`<div class="two-col">${guest.map((s,i)=>ssidSettings(s,i,true)).join('')}</div>`;
 }
 if(state.wifiTab==='mesh')content=meshSettings();
 if(state.wifiTab==='nearby')content=`<div class="two-col">${[0,1].map(channelLoadPanel).join('')}</div>`+banner('Channel load above comes from the firmware’s own background scan and costs nothing. A manual scan lists the networks around you, but makes the radio briefly listen on other channels: clients on that band, and mesh backhaul on 5 GHz, can pause for a few seconds.')+`<div class="two-col">${[0,1].map(nearbyBand).join('')}</div>`;
 return `<div class="tabs" role="tablist">${tabs.map(([id,title,ic])=>`<button class="tab ${id===state.wifiTab?'active':''}" role="tab" aria-selected="${id===state.wifiTab}" data-action="wifi-tab" data-tab="${id}">${icon(ic)}<span>${title}</span></button>`).join('')}</div>${content}`;
}
function network(){
 const mode=val('network','lan','proto','dhcp');
 const t=pageTabs('network',[['settings','Settings','sliders'],['interfaces','Ports & interfaces','ethernet'],['routes','Routes','arrowRight',list(state.data.routes?.routes).length],['adblock','Ad blocking','shield'],['router','Router features','globe']]);
 return t.bar+(t.cur==='settings'?(banner('This device is a bridge and access point. DNS here controls the access point’s own resolver. Your upstream router supplies client addresses and DNS; the main LAN DHCP server stays off.'))+(`<div class="two-col">${panel('Management address','Changes have a 90-second confirmation window',`<div class="form-grid">${field('network','lan','proto','Address method',{options:[['dhcp','Automatic · DHCP'],['static','Static IPv4']]})}${field('network','lan','hostname','DHCP client hostname',{fallback:'',hint:'Optional name sent to the upstream DHCP server.'})}${field('network','lan','ipaddr','Static / fallback IPv4 address')}${field('network','lan','netmask','IPv4 subnet mask')}${field('network','lan','gateway','Static gateway',{hint:'Used with a static management address.'})}${field('network','lan','mtu','Interface MTU',{type:'number',fallback:'1500',min:1280,max:1500})}</div><p class="mini-info">Current address ${h(address())}. ${mode==='dhcp'?'The saved static address is only a fallback.':'Use the recovery banner’s reconnect button after applying to reach the new address.'}</p>`,'','','network')}${panel('DNS & bridge','Management resolver and local forwarding',`<div class="form-grid">${field('network','lan','dns','Custom DNS servers',{type:'list',wide:true,hint:'IP addresses, one per line. Turn off upstream DNS to use only this list.'})}</div>${toggle('network','lan','peerdns','Use upstream DNS','Accept resolver addresses from the gateway.',{fallback:'1'})}${toggle('network','lan','stp','Spanning tree · STP','Helps prevent loops when both Ethernet ports are connected.',{fallback:'1'})}${toggle('network','lan','igmp_snooping','IGMP snooping','Limit multicast flooding on the bridge.',{fallback:'1'})}${toggle('network','lan','multicast_querier','Multicast querier','Keep multicast memberships refreshed.',{fallback:'1'})}${toggle('network','lan6','disabled','IPv6 management','Request an IPv6 address for the access point.',{inverted:true})}<p class="mini-info">Current resolvers: ${h(list(lan()['dns-server']).join(', ')||'—')}.</p>`,'','','server')}</div>`):t.cur==='interfaces'?(panel('Ethernet ports','Link state and negotiated speed',table(['Port','Link','Speed','Loop','CRC errors','MAC address','Errors RX / TX'],['eth0','eth1'].map(name=>{const p=state.data[name]||{},s=p.statistics||{},l=lanPort(name);return [`<span class="cell-icon">${icon('ethernet')}${h(name)}</span><small>${h(String(l.ifname||'').replace(/\(.*\)/,'')||(name==='eth0'?'WAN':'LAN'))} socket</small>`,badge(p.carrier?'Connected':'No link',p.carrier?'':'neutral'),h(linkSpeed(p)),l.loopstatus===undefined?'—':l.loopstatus?badge('Loop detected','warn'):badge('None','neutral'),h(l.crc??'—'),`<span class="mono">${h(p.macaddr||'—')}</span>`,`${s.rx_errors??0} / ${s.tx_errors??0}`];})),'','full','ethernet'))+(panel('Live interfaces','Addresses and link state reported by netifd',table(['Interface','State','Protocol','IPv4','IPv6'],list(state.data.interfaces?.interface).map(x=>[h(x.interface),badge(x.up?'Up':'Down',x.up?'':'neutral'),h(x.proto),list(x['ipv4-address']).map(a=>h(`${a.address}/${a.mask}`)).join('<br>')||'—',list(x['ipv6-address']).map(a=>h(`${a.address}/${a.mask}`)).join('<br>')||'—'])),'','full','network')):t.cur==='adblock'?adblockPanel():t.cur==='routes'?(panel('Routing table','Routes used by the access point',table(['Destination','Next hop','Device','Metric'],list(state.data.routes?.routes).map(x=>[h(x.target),h(x.nexthop),h(x.device),h(x.metric)])),'','full','arrowRight')+staticRoutes(false)+staticRoutes(true)):routerFeatures());
}
function firewall(){
 const rules=entries('firewall').filter(([,r])=>r['.type']==='rule'),zones=entries('firewall').filter(([,r])=>r['.type']==='zone');
 const t=pageTabs('firewall',[['rules','Rules','shield',rules.length],['new','New rule','plus']]);
 return t.bar+(t.cur==='rules'?(banner('These rules govern traffic routed by or addressed to the access point. Wi-Fi-to-LAN traffic on the same bridge can bypass IP firewall rules. ISP restrictions and the local management rules stay visible for inspection.'))+(panel('Existing rules',`${rules.length} rules · owner rules start with “Orbit:”`,table(['Rule','From → to','Match','Action','State','Owner controls'],rules.map(([id,r])=>[h(r.name||id),`${h(r.src||'AP')} → ${h(r.dest||'AP')}`,`${h(list(r.proto).join(' '))} ${h(r.dest_port||'')}<small>${h(list(r.src_ip).join(', '))}${r.dest_ip?' → '+h(list(r.dest_ip).join(', ')):''}</small>`,badge(r.target,r.target==='ACCEPT'?'blue':'neutral'),badge(r.enabled==='0'?'Disabled':'Enabled',r.enabled==='0'?'neutral':''),String(r.name).startsWith('Orbit:')?`<div class="rules-actions">${btn(r.enabled==='0'?'Enable':'Disable','rule-toggle','quiet compact',`data-section="${h(id)}"`)}${btn('Remove','rule-delete','danger compact',`data-section="${h(id)}"`,'trash')}</div>`:`<span class="muted">${icon('lock')} ${h(String(r.name).startsWith('Orbit guest:')?'Guest policy':'System policy')}</span>`])),'','full','shield')):(panel('New owner rule','Rules go into the review draft before they touch the router',`<form id="rule-form"><div class="form-grid"><label class="field">Rule name<input name="name" required maxlength="48" placeholder="Example: Block a destination"></label><label class="field">Action<select name="target"><option>REJECT</option><option>DROP</option><option>ACCEPT</option></select></label><label class="field">Source zone<select name="src">${zones.map(([,x])=>`<option value="${h(x.name)}">${h(x.name)}</option>`).join('')}</select></label><label class="field">Destination<select name="dest"><option value="">This access point · input</option>${zones.map(([,x])=>`<option value="${h(x.name)}">${h(x.name)} · forwarded traffic</option>`).join('')}</select></label><label class="field">Protocol<select name="proto"><option value="tcp">TCP</option><option value="udp">UDP</option><option value="tcp udp">TCP + UDP</option><option value="icmp">ICMP</option><option value="all">All protocols</option></select></label><label class="field">IP family<select name="family"><option value="ipv4">IPv4</option><option value="ipv6">IPv6</option></select></label><label class="field">Source IP or CIDR<input name="src_ip" placeholder="Optional"></label><label class="field">Destination IP or CIDR<input name="dest_ip" placeholder="Optional"></label><label class="field">Destination ports<input name="dest_port" placeholder="Optional · 443 or 1000-2000"></label></div><div class="modal-actions"><button class="button primary" type="submit">${icon('plus')}<span>Add rule to draft</span></button></div></form>`,'','','plus')));
}
const recordTime=r=>{const v=r.Time??r.time??r.timestamp;if(v===undefined||v===null||v==='')return NaN;const n=Number(v);return Number.isFinite(n)?n*1000:Date.parse(v);};
function stabilityPanel(){
 const records=list(state.data.reboots?.records).map(r=>({reason:String(r.RebootReason||r.Reason||r.reason||r.rebootReason||'Unknown'),at:recordTime(r)}));
 const trusted=records.filter(r=>Number.isFinite(r.at)&&!/unsynchron/i.test(r.reason)),now=Date.now(),day=86400000;
 const within=(ms,power)=>trusted.filter(r=>now-r.at>=0&&now-r.at<ms&&(!power||/DGASP/i.test(r.reason))).length;
 const days=Array.from({length:30},(_,i)=>{const end=now-i*day;return trusted.filter(r=>r.at<=end&&r.at>end-day).length;}).reverse(),max=Math.max(1,...days);
 const card=(label,value,note,ic)=>`<div class="stat-card"><div class="stat-top"><span class="stat-icon">${icon(ic)}</span>${label}</div><div class="stat-value">${value}</div><div class="stat-note">${note}</div></div>`;
 return `<div class="stats-grid">${card('Power losses · 24 h',within(day,true),`${within(day,false)} restarts in total`,'bolt')}${card('Power losses · 7 days',within(7*day,true),`${within(7*day,false)} restarts in total`,'bolt')}${card('Power losses · 30 days',within(30*day,true),`${within(30*day,false)} restarts in total`,'power')}${card('Current uptime',state.data.info?.uptime===undefined?'—':duration(state.data.info.uptime),`Last: ${h([state.data.info?.rebootReason,state.data.info?.rebootSubReason].filter(Boolean).join(' / ')||'unknown')}`,'clock')}</div>`+
  panel('Restarts per day','Last 30 days, from device records with a synchronized clock',`<div class="channel-bars day-bars" role="img" aria-label="Restarts per day for the last 30 days">${days.map((n,i)=>`<div class="channel-bar ${n?'own':''}" title="${n} restart${n===1?'':'s'}"><span class="bar-wrap"><span class="bar" style="height:${n?Math.max(8,n/max*100):3}%"></span></span><small>${i%5===4?`${29-i}d`:''}</small></div>`).join('')}</div><p class="mini-info">${records.length-trusted.length} record${records.length-trusted.length===1?' has':'s have'} no trustworthy time (marked NTP_Unsynchronized) and are left out. DGASP is the firmware’s power-loss classification.</p>`,'','','activity');
}
function historyTable(kind){
 const records=list(state.data[kind==='restart'?'reboots':'upgrades']?.records);
 return kind==='restart'?table(['Device-recorded time','Reason'],records.slice(0,30).map(r=>{const reason=r.RebootReason||r.Reason||r.reason||r.rebootReason||'Unknown';return [h(time(r.Time||r.time||r.timestamp)),badge(reason,/DGASP/i.test(reason)?'warn':'neutral')];})):table(['Device-recorded time','Previous','Installed','Result'],records.slice(0,20).map(r=>[h(time(r.Time)),h(r.preversion),h(r.version),h(r.status)]));
}
function linkEvents(){
 if(state.optional.linkHistory)return `<div class="empty-state">${icon('info')}<span>Link history becomes available after this Orbit version is installed.</span></div>`;
 const events=list(state.data.linkHistory?.history).slice().sort((a,b)=>b.timestamp-a.timestamp).slice(0,30);
 return table(['Device-recorded time','Interface','Event'],events.map(e=>[h(time(e.timestamp)),h(e.interface),badge(e.action==='ifup'?'Up':e.action==='ifdown'?'Down':e.action,e.action==='ifup'?'blue':'neutral')]),'No link events recorded.');
}
function speedPanel(){
 const records=list(state.data.speedtests?.records).slice().sort((a,b)=>b.time-a.time),last=records[0],run=state.speedtest;
 const big=(label,value,unit,cls='')=>`<div><small>${label}</small><strong class="${cls}">${value}<span>${unit}</span></strong></div>`;
 const live=run?.running?`<div class="speed-live"><span class="spinner"></span><span>${run.server?`Testing via ${h(run.server)}`:'Selecting a server…'} · ${Number(run.dn||0).toFixed(1)} down / ${Number(run.up||0).toFixed(1)} up Mbps</span></div>`:'';
 return `${last?`<div class="chart-summary speed">${big('Download',Number(last.dn).toFixed(0),'Mbps','down')}${big('Upload',Number(last.up).toFixed(0),'Mbps','up')}${big('Latency',h(last.lat),'ms')}</div>`:''}${live}${table(['Time','Down / up','Latency'],records.slice(0,8).map(r=>[`${h(time(r.time))}<small>${h(r.sv)}</small>`,`${Number(r.dn).toFixed(1)} / ${Number(r.up).toFixed(1)} Mbps`,`${h(r.lat)} ms`]),'No speed tests recorded.')}<p class="mini-info">Runs the firmware’s built-in Ookla test from the access point. It measures the access point’s own path, which can be slower than a wired computer.</p>`;
}
function diagnostics(){
 const history=list(state.data.temperatureHistory?.history).filter(s=>s.name===state.sensor&&Number.isFinite(s.temperature)&&s.temperature>=-40&&s.temperature<=150).sort((a,b)=>a.timestamp-b.timestamp);
 const t=pageTabs('diagnostics',[['health','Health','thermometer'],['speed','Speed test','bolt'],['history','Restarts & events','power'],['capture','Capture','radar'],['logs','Logs & checks','terminal']]);
 return t.bar+(t.cur==='health'?(panel('Chip temperatures','Six valid sensors; minimum and maximum come from the device',temperaturePanel(),'','','thermometer'))+(`<div class="grid-main">${panel('Temperature history','Up to 60 device-recorded samples',`${svgChart([{name:sensorNames[sensors().find(x=>x.name===state.sensor)?.description]||state.sensor,values:history.map(x=>x.temperature)}],{minZero:false,format:v=>`${v.toFixed(0)} °C`})}<div class="legend-meta"><span>${history.length?time(history[0].timestamp):'No samples reported'}</span><span>${history.length?time(history.at(-1).timestamp):''}</span></div>`,`<select id="history-sensor" aria-label="Temperature history sensor" class="table-filter">${sensors().map(s=>`<option value="${h(s.name)}" ${s.name===state.sensor?'selected':''}>${h(sensorNames[s.description]||s.description)}</option>`).join('')}</select>`,'','clock')}${panel('Ethernet ports','Counters since this boot',table(['Port','Link','RX / TX','Errors'],['eth0','eth1'].map(name=>{const p=state.data[name]||{},s=p.statistics||{};return [h(name),`${badge(p.carrier?'Connected':'No link',p.carrier?'':'neutral')}<small>${h(linkSpeed(p))}</small>`,`${bytes(s.rx_bytes)}<small>${bytes(s.tx_bytes)}</small>`,`${s.rx_errors??0} / ${s.tx_errors??0}`];})),'','','ethernet')}</div>`)+(panel('Live traffic','Samples collected while this page is open',trafficGraph(),portSelect(),'','activity'))+recordedPanel():t.cur==='capture'?capturePanel():t.cur==='speed'?localSpeedPanel()+speedSchedule()+(panel('Speed test','From the access point to the Internet',speedPanel(),btn(state.speedtest?.running?'Testing…':'Run speed test','speedtest','compact',state.speedtest?.running||state.pending?'disabled':'','bolt'),'','bolt')):t.cur==='history'?stabilityPanel()+(`<div class="two-col">${panel('Restart history','DGASP is the firmware’s power-loss classification',historyTable('restart')+`<p class="mini-info">“Normal / CLI” includes requested software restarts. A power-loss label cannot tell a loose adapter from a failing power supply, a crash or a watchdog event. Old dates can be wrong if the clock had not synchronized.</p>`,'','','power')}${panel('Firmware history','Device records, including earlier versions',historyTable('firmware'),'','','chip')}</div>`)+(panel('Link events','Interface up/down records kept by the device',linkEvents(),'','','ethernet')):(panel('Logs & network checks','Bounded views read on demand',`<div class="tabs">${[['syslog','System log'],['dmesg','Kernel log'],['processes','Processes']].map(([id,title])=>`<button class="tab ${id===state.logTab?'active':''}" data-action="log-tab" data-tab="${id}">${title}</button>`).join('')}<span class="tab-spacer"></span>${btn('Reload','log-refresh','quiet compact','','refresh')}${btn('Download','log-download','quiet compact','','download')}${btn('Support bundle','support-bundle','quiet compact','title="Logs and status with passwords redacted"','file')}</div><pre class="code-view" id="log-output">${h(state.log||'Choose “Reload” to read this view.')}</pre><div class="section-label">Network check</div><form id="diagnostic-form" class="form-inline"><select name="tool" aria-label="Network check"><option value="ping">Ping · 4 packets</option><option value="ping6">Ping IPv6</option><option value="traceroute">Traceroute</option><option value="traceroute6">Traceroute IPv6</option><option value="dns">DNS lookup</option></select><input name="host" aria-label="Hostname or IP" required placeholder="Hostname or IP address" maxlength="253"><button class="button" type="submit">${icon('activity')}<span>Run check</span></button></form><pre class="code-view" id="diagnostic-output" ${state.diagOutput?'':'hidden'}>${h(state.diagOutput)}</pre>`,'','','terminal'))+logSettings());
}
function actionCard(title,text,button,ic='arrowRight'){return `<div class="action-card"><span class="stat-icon">${icon(ic)}</span><div class="action-copy"><h4>${h(title)}</h4><p>${text}</p></div>${button}</div>`;}
const ispServices=[['easycwmpd','TR-069 provisioning','Lets FPT change settings and push firmware remotely.'],['fpt_agent','FPT cloud agent','Remote commands and signed self-updates from FPT.'],['bulkdatad','Statistics reporting','Uploads usage statistics to the provider.'],['remotegui','Remote support GUI','Provider-side web support access.'],['tr069_stund','TR-069 STUN client','Lets the provider reach TR-069 through NAT.'],['tr069_udp','TR-069 UDP echo','Provider line diagnostics.'],['tr069_udpechoclient','TR-069 echo client','Provider line diagnostics.'],['obuspa','USP agent','Newer remote-management protocol.'],['rtty','Remote terminal','Remote shell access over the provider’s relay.']];
function ispPanel(){
 const startup=list(state.data.startup?.initscripts);
 return panel('ISP remote management','Off by default. Turning one on is saved and survives a restart',ispServices.filter(([name])=>startup.some(s=>s.name===name)).map(([name,title,text])=>{const s=startup.find(x=>x.name===name),on=!!s?.enabled;return `<div class="field-row isp-row"><div><h4>${h(title)} <span class="mono muted">${h(name)}</span></h4><p>${h(text)} ${serviceRunning(name)?badge('Running','warn'):badge('Not running','neutral')}</p></div><label class="toggle"><input type="checkbox" aria-label="${h(title)}" data-action="isp-toggle" data-service="${h(name)}" data-title="${h(title)}" ${on?'checked':''} ${state.pending?'disabled':''}><span class="toggle-track"></span></label></div>`;}).join('')+`<p class="mini-info">Local admin, LAN, Wi-Fi and firewall settings are not changed by these switches. Provider support accounts removed earlier stay removed.</p>`,badge(startup.some(s=>ispServices.some(([n])=>n===s.name)&&s.enabled)?'Some on':'All off',startup.some(s=>ispServices.some(([n])=>n===s.name)&&s.enabled)?'warn':''),'','shieldCheck');
}
function system(){
 const sys=entries('system').find(([,s])=>s['.type']==='system')?.[0],startup=list(state.data.startup?.initscripts),maint=state.data.maintenance||{},b=state.data.board||{},info=state.data.info||{},disk=state.data.disk?.root;
 const device=panel('Device','Hardware and software of this access point',`<div class="detail-list">${detail('Model',h(b.model_name||'AP-AX3000C'))}${detail('Hostname',h(b.hostname||'—'))}${detail('Firmware',h(firmware()))}${detail('Kernel',h(b.kernel||'—'))}${detail('Platform',h(String(b.model||'—').replace(/^Qualcomm Technologies, Inc\.\s*/,'Qualcomm ')))}${detail('Serial number',`<span class="mono">${h(b.serial_number||'—')}</span>`)}${detail('Base MAC',`<span class="mono">${h(b.wan_mac||'—')}</span>`)}${detail('Load average',list(info.load).map(x=>(x/65536).toFixed(2)).join(' · ')||'—')}${detail('RAM storage free',disk?`${bytes(disk.free)} of ${bytes(disk.total)}`:'—')}</div>`,'','','chip');
 const t=pageTabs('system',[['device','Device','chip'],['maintenance','Maintenance','key'],['security','Passwords','lock'],['firmware','Firmware & backup','download'],['isp','ISP access','shieldCheck'],['remote','Remote access','globe'],['services','Services','server'],['schedules','Schedules','calendar',state.schedules.length]]);
 return t.bar+(t.cur==='device'?(`<div class="two-col">${device}${panel('Identity & time','Hostname and time synchronization',`<div class="form-grid">${sys?field('system',sys,'hostname','Device hostname'):''}${sys?field('system',sys,'zonename','Timezone name',{hint:'Display name, e.g. Asia/Ho Chi Minh.'}):''}${sys?field('system',sys,'timezone','POSIX timezone',{hint:'ICT-7 for Vietnam. Schedules use this timezone.'}):''}${field('system','ntp','server','Time servers',{type:'list',wide:true})}</div>${toggle('system','ntp','enabled','Automatic time synchronization','Use the configured NTP servers.',{fallback:'1'})}`,'','','clock')}</div>`):t.cur==='maintenance'?(panel('Maintenance','Temporary access closes automatically',actionCard('Root SSH',maint.active?`Open to <strong>${h(maint.address)}</strong> only. Closes in ${clock(Math.max(0,Math.ceil((maint.deadline-Date.now())/1000)))}.`:'Opens TCP 22 to this browser’s IPv4 address for 80 seconds. Other sources and IPv6 stay blocked, and saved SSH settings return automatically.',maint.active?btn('Close SSH','ssh-close','danger','','x'):btn('Open SSH','ssh-open','primary','','terminal'),'terminal')+actionCard('Restart','Disconnects Wi-Fi and Ethernet clients while the device restarts.',btn('Restart…','reboot','danger','','power'),'power')+`<p class="mini-info">SSH username <span class="mono">root</span>, with your root password.</p>`,'','','key')+historiesPanel()):t.cur==='security'?securityPanels():t.cur==='firmware'?firmwarePanels():t.cur==='isp'?ispPanel():t.cur==='remote'?remotePanel():t.cur==='services'?(panel('Services','Runtime controls for DNS, time, logging and mesh',table(['Service','Runtime','Startup','Controls'],startup.filter(x=>controllableServices.has(x.name)||x.name==='dropbear').map(s=>[`<span class="mono">${h(s.name)}</span>`,badge(serviceRunning(s.name)?'Running':'Stopped',serviceRunning(s.name)?'blue':'neutral'),badge(s.enabled?'Enabled':'Disabled',s.enabled?'blue':'neutral'),protectedServices.has(s.name)?`<span class="muted">${icon('lock')} ${s.name==='dropbear'?'Use timed SSH':'ISP switches above'}</span>`:`<div class="rules-actions">${['start','stop','restart'].map(a=>btn(a[0].toUpperCase()+a.slice(1),'service','quiet compact',`data-service="${h(s.name)}" data-method="${a}"`)).join('')}</div>`])),'','full','server')):(panel('Scheduled actions','Saved schedules run on the access point even when this browser is closed',table(['Action','Local time','Days','State',''],state.schedules.map(s=>[h(scheduleActions[s.action]||s.action),`${String(s.hour).padStart(2,'0')}:${String(s.minute).padStart(2,'0')}`,h(s.days.length===7?'Every day':s.days.map(d=>['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][d]).join(', ')),badge(s.enabled?'Enabled':'Disabled',s.enabled?'':'neutral'),btn('Remove','schedule-delete','danger compact',`data-id="${h(s.id)}"`,'trash')]),'No schedules yet.')+`<div class="panel-body"><div class="section-label">New schedule</div><form id="schedule-form"><div class="form-grid three"><label class="field">Action<select name="action">${Object.entries(scheduleActions).map(([id,title])=>`<option value="${id}">${title}</option>`).join('')}</select></label><label class="field">Router local time<input type="time" name="time" value="04:00" required></label><label class="field">Days<select name="days"><option value="0,1,2,3,4,5,6">Every day</option><option value="1,2,3,4,5">Weekdays</option><option value="0,6">Weekends</option>${['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'].map((d,i)=>`<option value="${i}">${d}</option>`).join('')}</select></label></div><p class="mini-info">Router time: ${h(routerClock())}. Radio schedules act at runtime; saved radio settings return on restart. Turning off 5 GHz can disconnect a wireless mesh uplink, so add a matching “on” schedule first.</p><div class="modal-actions"><button class="button primary" type="submit">${icon('calendar')}<span>Review schedule</span></button></div></form></div>`,'','full','calendar'))+stockTimers());
}

// ---- Stock-parity features -------------------------------------------------
const bool=x=>x?'1':'0';
function radioAdvanced(i){
 const section=`wifi${i}`,vap=primary[i],adv=state.data.wifiadv?.adv?.[i?'5G':'2G']||{};
 return `<div class="section-label">Advanced</div><div class="form-grid">${field('wireless',section,'rts','RTS threshold',{type:'number',fallback:String(adv.rts??2347),min:1,max:2347,hint:'2347 turns RTS/CTS off.'})}</div>`+
  toggle('wireless',vap,'he_dl_ofdma','Downlink OFDMA','Wi-Fi 6 multi-user scheduling toward clients.',{fallback:bool(adv.dl_ofdma??true)})+
  toggle('wireless',vap,'he_ul_ofdma','Uplink OFDMA','Wi-Fi 6 multi-user scheduling from clients.',{fallback:bool(adv.ul_ofdma??true)})+
  toggle('wireless',vap,'mu_mimo','MU-MIMO','Serve several capable clients at the same time.',{fallback:bool(adv.mu_mimo)})+
  toggle('wireless',vap,'uapsd','Power save · U-APSD','Lets battery-powered devices sleep between frames.',{fallback:bool(adv.uapsd??true)})+
  toggle('wireless',section,'amsdu','Frame aggregation · A-MSDU','Higher throughput for most clients.',{fallback:'1'})+
  (i?toggle('wireless',section,'blockdfslist','Allow DFS channels','Radar-shared channels 52–144 need a scan before use.',{inverted:true,fallback:bool(!(adv.dfs_enabled??true))}):'');
}
function bothRadios(){
 const adv=state.data.wifiadv?.adv?.['5G']||{};
 if(!cfg('wireless','qcawifi')['.type'])return '';
 return panel('Both radios','Settings shared by the 2.4 and 5 GHz radios',toggle('wireless','qcawifi','twt_enable','Target wake time · TWT','Wi-Fi 6 devices schedule wake-ups to save battery.',{fallback:bool(adv.twt??true)})+`<p class="mini-info">BSS colouring: ${adv.bss_coloring===undefined?'unknown':adv.bss_coloring?'on':'off'} (set by the driver).</p>`,'','','sliders');
}
function lanPort(name){return list(state.data.lanstatus?.list).find(p=>String(p.ifname).includes(`(${name})`))||{};}
function staticRoutes(v6){
 const rows=list(state.data[v6?'routes6cfg':'routes4cfg']?.data),err=state.optional[v6?'routes6cfg':'routes4cfg'];
 return panel(v6?'IPv6 static routes':'IPv4 static routes','Saved by the firmware and applied when added',err?`<div class="empty-state">${icon('info')}<span>Static routes are unavailable: ${h(err)}</span></div>`:table(['Network',v6?'Prefix':'Netmask','Gateway',''],rows.map(r=>[`<span class="mono">${h(r.Network)}</span>`,h(v6?r.Prefix:r.Netmask),`<span class="mono">${h(r.Gateway)}</span>`,btn('Remove','route-delete','danger compact',`data-v6="${v6?1:0}" data-index="${h(r.index)}"`,'trash')]),'No static routes.')+`<div class="panel-body"><form class="route-form" data-v6="${v6?1:0}"><div class="form-grid three"><label class="field">Network<input name="network" required placeholder="${v6?'2001:db8::':'10.0.0.0'}"></label><label class="field">${v6?'Prefix length':'Netmask'}<input name="mask" required placeholder="${v6?'64':'255.255.255.0'}"></label><label class="field">Gateway<input name="gateway" required placeholder="${v6?'fe80::1':'192.168.1.1'}"></label></div><div class="modal-actions"><button class="button" type="submit">${icon('plus')}<span>Add route</span></button></div></form></div>`,'','full','arrowRight');
}
// Router-mode features use the same firmware calls as the stock pages. They are
// locked in bridge mode and untested on a unit running in router mode.
const routerMode=()=>!!state.data.opmode?.mode&&state.data.opmode.mode!=='bridge';
const truthy=x=>x===true||x===1||x==='1'||x==='true';
const RF={portfwd:{get:'portfwd_get',set:'portfwd_set',key:'redirect'},parental:{get:'parentctrl_get',set:'parentctrl_set',key:'blocking_list'},website:{get:'websitefilter_get',set:'websitefilter_set',key:'blocking_list'},dhcpres:{get:'dhcp_reservation_get',set:'dhcp_reservation_set',key:'host'}};
const rfRows=kind=>list(state.data[kind]?.[RF[kind].key]);
const flip=x=>typeof x==='boolean'?!x:truthy(x)?'0':'1';
const UNTESTED=badge('Untested','warn');
function rfGuard(){
 if(!routerMode())throw new Error('Router-mode features can only be changed while the access point runs in router mode.');
 if(state.pending)throw new Error('Finish the confirmation window first.');
}
async function rfSaveList(kind,delta){
 rfGuard();
 // The stock website-filter page drops _idx before sending; the others keep it.
 const items=delta.map(row=>{const x={...row};if(kind==='website')delete x._idx;return x;});
 const r=await api('data_repo.weboui',RF[kind].set,{[RF[kind].key]:items},60000);
 if(r?.status===false)throw new Error('The firmware rejected the change.');
 state.data[kind]=await api('data_repo.weboui',RF[kind].get);render();
}
function rfConfirm(title,detail,run){return confirmAction(title,`${detail} This saves immediately, without the 90-second rollback, and has not been tested on a unit in router mode. Keep a configuration backup.`,run);}
function rfRowActions(kind,row){const idx=h(row._idx??'');return `<div class="rules-actions">${'enabled' in row?btn(truthy(row.enabled)?'Disable':'Enable','rf-toggle','quiet compact',`data-kind="${kind}" data-idx="${idx}"`):''}${btn('Remove','rf-delete','danger compact',`data-kind="${kind}" data-idx="${idx}"`,'trash')}</div>`;}
const stateBadge=row=>'enabled' in row?badge(truthy(row.enabled)?'On':'Off',truthy(row.enabled)?'':'neutral'):'';
function rfAddForm(id,fields,label){return `<div class="panel-body"><form id="${id}" class="rf-form"><div class="form-grid three">${fields}</div><div class="modal-actions"><button class="button" type="submit">${icon('plus')}<span>${label}</span></button></div></form></div>`;}
function routerSummary(){
 const d=state.data,on=(x,yes='On',no='Off')=>x?badge(yes,'warn'):badge(no,'neutral'),count=(n,unit)=>n?badge(`${n} ${unit}`,'warn'):badge('None','neutral');
 const algs=Object.entries(d.alg||{}).filter(([,v])=>String(v)==='1').map(([k])=>k.toUpperCase());
 const rows=[
  ['Port forwarding',count(rfRows('portfwd').length,'rules')],['DMZ host',on(truthy(d.dmz?.dmz_v4?.enabled),d.dmz?.dmz_v4?.dest_ip||'On')],['UPnP port mapping',on(truthy(d.upnpd?.config?.enabled))],
  ['Dynamic DNS',truthy(cfg('ddns','myddns_ipv4').enabled)?badge('On','warn'):badge('Off','neutral')],['Parental control',count(rfRows('parental').length,'rules')],
  ['Website filtering',count(rfRows('website').length,'sites')],['DHCP reservations',count(rfRows('dhcpres').length,'hosts')],
  ['Protocol helpers (ALG)',algs.length?h(algs.join(', ')):badge('None','neutral')],['Remote web access from WAN',on(String(d.remoteweb?.State)==='1')]
 ];
 return panel('Current state','Saved router-mode settings, read from the firmware',`<div class="detail-list">${rows.map(([k,v])=>detail(k,v)).join('')}</div><p class="mini-info">Remote web access from the internet stays read-only in Orbit. Change the operating mode in the <a class="text-link" href="/">stock dashboard ${icon('external')}</a>.</p>`,badge(routerMode()?'Router mode':'Bridge mode','blue'),'','globe');
}
function routerFeatures(){
 const d=state.data,mode=d.opmode?.mode,routed=routerMode();
 const intro=routed?banner(`This access point runs in <strong>${h(mode)} mode</strong>. The controls below use the same firmware calls as the stock pages but <strong>have not been tested on a unit in router mode</strong>. Most of them save immediately, without the 90-second rollback.`,true)
  :banner(`This access point runs in <strong>${h(mode||'an unknown')} mode</strong>. These stock router features act on traffic the device routes itself, so they have no effect while it bridges to your main router, and Orbit keeps their controls locked. They unlock when the stock dashboard switches the unit to router mode (PPPoE, DHCP or static WAN). They are untested in that mode.`);
 const ports=panel('Port forwarding','Forward a port on the WAN side to a device on your network',table(['Protocol','External port','Device IP','Device port','State',''],rfRows('portfwd').map(r=>[h({'tcp udp':'TCP+UDP',tcp:'TCP',udp:'UDP'}[r.proto]||r.proto),`<span class="mono">${h(r.src_dport)}</span>`,`<span class="mono">${h(r.dest_ip)}</span>`,`<span class="mono">${h(r.dest_port)}</span>`,stateBadge(r),rfRowActions('portfwd',r)]),'No port forwarding rules.')+
  rfAddForm('rf-portfwd-form',`<label class="field">Protocol<select name="proto"><option value="tcp udp">TCP+UDP</option><option value="tcp">TCP</option><option value="udp">UDP</option></select></label><label class="field">External port<input name="src_dport" required placeholder="8080 or 8000-8100"></label><label class="field">Device IP<input name="dest_ip" required placeholder="192.168.1.20"></label><label class="field">Device port<input name="dest_port" required placeholder="80"></label>`,'Add rule'),UNTESTED,'full','arrowRight');
 const dmz=d.dmz?.dmz_v4||{},alg=d.alg||{};
 const single=`<div class="two-col">${panel('DMZ and UPnP','Expose one device, or let devices open ports themselves',`<form id="rf-dmz-form">${toggleRaw('enabled','DMZ host',truthy(dmz.enabled))}<div class="form-grid"><label class="field">DMZ device IP<input name="dest_ip" value="${h(dmz.dest_ip||'')}" placeholder="192.168.1.20"></label></div><div class="modal-actions"><button class="button" type="submit">${icon('check')}<span>Save DMZ</span></button></div></form><form id="rf-upnp-form">${toggleRaw('enabled','UPnP port mapping',truthy(d.upnpd?.config?.enabled))}<div class="modal-actions"><button class="button" type="submit">${icon('check')}<span>Save UPnP</span></button></div></form>`,UNTESTED,'','globe')}${panel('Protocol helpers (ALG)','Help these protocols work through NAT',`<form id="rf-alg-form">${['ftp','tftp','sip','h323','pptp','rtsp','l2tp','ipsec'].map(k=>toggleRaw(k,k.toUpperCase(),String(alg[k])==='1')).join('')}<div class="modal-actions"><button class="button" type="submit">${icon('check')}<span>Save helpers</span></button></div></form>`,UNTESTED,'','sliders')}</div>`;
 const parental=panel('Parental control','Block a device during set hours',table(['Name','Device','Days','Blocked from','State',''],rfRows('parental').map(r=>[h(r.name),`<span class="mono">${h(r.mac)}</span>`,h(list(r.weekdays).join(', ')),`${h(r.start)}–${h(r.stop)}`,stateBadge(r),rfRowActions('parental',r)]),'No parental control rules.')+
  rfAddForm('rf-parental-form',`<label class="field">Rule name<input name="name" required maxlength="32"></label><label class="field">Device MAC<input name="mac" required placeholder="aa:bb:cc:dd:ee:ff"></label><label class="field">Blocked from<input name="start" type="time" required value="22:00"></label><label class="field">Until<input name="stop" type="time" required value="06:00"></label><div class="wide">${dayChipsRaw({Mon:1,Tue:1,Wed:1,Thu:1,Fri:1,Sat:1,Sun:1})}</div>`,'Add rule'),UNTESTED,'full','clock');
 const website=panel('Website filtering','Block websites for every device or for chosen addresses',table(['Website','Devices',''],rfRows('website').map(r=>[h(r.website),h(list(r.ip).join(', ')),rfRowActions('website',r)]),'No blocked websites.')+
  rfAddForm('rf-website-form',`<label class="field">Website<input name="website" required placeholder="example.com"></label><label class="field">Devices<input name="ip" value="ALL" placeholder="ALL or IPs separated by spaces"></label>`,'Block website'),UNTESTED,'full','shield');
 const dhcp=panel('DHCP reservations','Always give a device the same address',table(['Device MAC','Address',''],rfRows('dhcpres').map(r=>[`<span class="mono">${h(r.mac)}</span>`,`<span class="mono">${h(r.ip)}</span>`,rfRowActions('dhcpres',r)]),'No reservations.')+
  rfAddForm('rf-dhcp-form',`<label class="field">Device MAC<input name="mac" required placeholder="aa:bb:cc:dd:ee:ff"></label><label class="field">Address<input name="ip" required placeholder="192.168.1.20"></label>`,'Add reservation'),UNTESTED,'full','network');
 const dd=cfg('ddns','myddns_ipv4')['.type']?panel('Dynamic DNS','Keep a hostname pointed at your WAN address; changes go through the review draft',`${toggle('ddns','myddns_ipv4','enabled','Dynamic DNS','Update the hostname when the WAN address changes.')}<div class="form-grid">${field('ddns','myddns_ipv4','service_name','Provider',{options:[['dyndns','Dyndns.org'],['noip','No-IP'],['changeip','ChangeIP'],['gnudip','GnuDIP'],['tzo','TZO'],['ods','ODS']]})}${field('ddns','myddns_ipv4','domain','Hostname')}${field('ddns','myddns_ipv4','username','Username')}${field('ddns','myddns_ipv4','password','Password',{secret:true,hint:'Leave blank to keep the saved password.'})}</div>`,UNTESTED,'','globe'):'';
 return intro+routerSummary()+`<fieldset class="rf-lock" ${routed?'':'disabled'}>${ports}${single}${parental}${website}<div class="two-col">${dhcp}${dd}</div></fieldset>`;
}
function capturePanel(){
 const c=state.data.captureStatus||{};
 return panel('Packet capture','A bounded tcpdump capture, kept privately on the access point and deleted after download',`<form id="capture-form"><div class="form-grid three"><label class="field">Interface<select name="iface"><option value="br-lan">br-lan · whole bridge</option><option value="eth0">eth0 · uplink port</option><option value="eth1">eth1 · LAN port</option><option value="ath0">ath0 · 2.4 GHz clients</option><option value="ath1">ath1 · 5 GHz clients</option></select></label><label class="field">Packets<input name="packets" type="number" min="10" max="5000" value="500" required></label><label class="field">Time limit (seconds)<input name="seconds" type="number" min="5" max="120" value="30" required></label></div><div class="modal-actions start">${c.running?btn('Stop capture','capture-stop','danger','','x'):`<button class="button primary" type="submit">${icon('radar')}<span>Start capture</span></button>`}${c.available&&!c.running?btn(`Download capture · ${bytes(c.size)}`,'capture-download','','','download'):''}</div></form>${c.running?`<div class="speed-live"><span class="spinner"></span><span>Capturing… ${bytes(c.size)} so far</span></div>`:''}<p class="mini-info">Open the .pcap file in Wireshark. Captures can contain private traffic from your devices; delete the file when you are done.</p>`,c.running?badge('Running','warn'):'','','radar');
}
function speedSchedule(){
 const s=state.data.speedCfg;if(!s)return '';
 return panel('Scheduled speed test','The firmware runs a test automatically on the chosen days',`<form id="speed-schedule-form">${toggleRaw('auto','Run automatically',s.auto)}<div class="form-grid three"><label class="field">Time<input type="time" name="schedule" value="${h(s.schedule||'03:00')}" required></label></div>${dayChipsRaw(s)}<div class="modal-actions"><button class="button" type="submit">${icon('check')}<span>Save schedule</span></button></div></form>`,'','','calendar');
}
function toggleRaw(name,label,on){return `<div class="field-row"><div><h4>${h(label)}</h4></div><label class="toggle"><input type="checkbox" name="${name}" aria-label="${h(label)}" ${on?'checked':''}><span class="toggle-track"></span></label></div>`;}
const weekdays=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
function dayChipsRaw(s){return `<div class="day-chips" role="group" aria-label="Days">${weekdays.map(d=>`<label class="day-chip"><input type="checkbox" name="${d}" ${s[d]?'checked':''}><span>${d}</span></label>`).join('')}</div>`;}
function dayChips(config,section,label){return `<div class="day-chips" role="group" aria-label="${h(label)} days">${weekdays.map(d=>`<label class="day-chip"><input type="checkbox" data-config="${config}" data-section="${h(section)}" data-option="${d}" data-label="${h(label)} · ${d}" data-default="0" ${String(val(config,section,d,'0'))==='1'?'checked':''}><span>${d}</span></label>`).join('')}</div>`;}
function stockTimers(){
 const rb=entries('aeiRebootTimer').find(([,s])=>s['.type']==='RebootTimer')?.[0],wf=entries('aeiWiFiTimer').find(([,s])=>s['.type']==='WiFiTimer')?.[0];
 if(!rb&&!wf)return '';
 return panel('Firmware timers','The stock dashboard’s own reboot and Wi-Fi timers; changes go through the review draft',(rb?`${toggle('aeiRebootTimer',rb,'Enable','Reboot timer','Restarts the access point at the set time.')}<div class="form-grid three">${field('aeiRebootTimer',rb,'Time','Restart time',{type:'time'})}</div>${dayChips('aeiRebootTimer',rb,'Reboot timer')}`:'')+(wf?`<div class="section-label">Wi-Fi timer</div>${toggle('aeiWiFiTimer',wf,'Enable','Wi-Fi time switch','Both radios turn on at the start time and off at the end time on the chosen days. Turning 5 GHz off also cuts the mesh backhaul. While this switch is off, the firmware keeps both radios on.')}<div class="form-grid three">${field('aeiWiFiTimer',wf,'StartTime','Start time',{type:'time'})}${field('aeiWiFiTimer',wf,'EndTime','End time',{type:'time'})}</div>${dayChips('aeiWiFiTimer',wf,'Wi-Fi timer')}`:''),'','','clock');
}
function logSettings(){
 const sys=entries('system').find(([,s])=>s['.type']==='system')?.[0];if(!sys)return '';
 const levels=[['1','Alert'],['2','Critical'],['3','Error'],['4','Warning'],['5','Notice'],['6','Info'],['7','Debug'],['8','Everything']];
 return panel('Log settings','Log level and forwarding to a syslog server on your network',`<div class="form-grid">${field('system',sys,'conloglevel','Console log level',{options:levels,fallback:'4'})}${field('system',sys,'log_size','Log buffer (KB)',{type:'number',fallback:'64',min:16,max:4096})}</div>${toggle('system',sys,'log_remote','Send logs to a syslog server','For example a NAS or a computer running a syslog collector.',{fallback:'0'})}<div class="form-grid three">${field('system',sys,'log_ip','Server IP address')}${field('system',sys,'log_port','Port',{type:'number',fallback:'514',min:1,max:65535})}${field('system',sys,'log_proto','Protocol',{options:[['udp','UDP'],['tcp','TCP']],fallback:'udp'})}</div>`,'','','file');
}
function securityPanels(){
 return `<div class="two-col">${panel('Admin password','Used by Orbit and the stock dashboard',`<form id="admin-password-form"><div class="form-grid"><label class="field wide">Current password<input name="current" type="password" autocomplete="current-password" required></label><label class="field">New password<input name="password" type="password" autocomplete="new-password" minlength="8" maxlength="63" required></label><label class="field">Confirm new password<input name="confirm" type="password" autocomplete="new-password" required></label></div><div class="modal-actions"><button class="button primary" type="submit">${icon('key')}<span>Change admin password</span></button></div></form>`,'','','key')}${panel('Root password','Used for SSH maintenance sessions',`<form id="root-password-form"><div class="form-grid"><label class="field wide">Current admin password<input name="current" type="password" autocomplete="current-password" required></label><label class="field">New root password<input name="password" type="password" autocomplete="new-password" minlength="8" maxlength="63" required></label><label class="field">Confirm root password<input name="confirm" type="password" autocomplete="new-password" required></label></div><div class="modal-actions"><button class="button primary" type="submit">${icon('terminal')}<span>Change root password</span></button></div></form><p class="mini-info">The SSH helper on your computer reads this password from <span class="mono">AX3000C_ADMIN_PASSWORD</span>; update it there too.</p>`,'','','terminal')}</div>`;
}
function firmwarePanels(){
 return `<div class="two-col">${panel('Backup & restore','Configuration archives',actionCard('Download backup','A private archive of the configuration and dashboard files. It contains passwords.',btn('Download backup','backup','','','download'),'download')+`<div class="action-card"><span class="stat-icon">${icon('refresh')}</span><div class="action-copy"><h4>Restore a backup</h4><p>A backup made before the ISP lockdown would switch FPT management back on.</p><input type="file" id="restore-file" accept=".tar.gz,.tgz,application/gzip" aria-label="Backup archive"></div>${btn('Restore…','restore','')}</div>`,'','','download')}${panel('Firmware','Installed: '+h(firmware()),`<div class="action-card"><span class="stat-icon">${icon('chip')}</span><div class="action-copy"><h4>Install firmware manually</h4><p>The image is checked before anything is written. Automatic updates stay off.</p><input type="file" id="firmware-file" accept=".bin,.img,.itb" aria-label="Firmware image"><label class="check-line"><input type="checkbox" id="firmware-keep" checked> Keep settings (keeps Orbit and the ISP lockdown files)</label></div>${btn('Check & install…','upgrade','')}</div>`+actionCard('Factory reset','Erases every setting, removes Orbit and switches FPT remote management back on.',btn('Reset…','factory-reset','danger','','power'),'alert'),'','','chip')}</div>`;
}
async function uploadFile(file,target){
 if(!file)throw new Error('Choose a file first.');
 await api('oui.system','drop_caches',{},20000).catch(()=>{});
 const form=new FormData();form.append('sessionid',state.sid);form.append('filename',target);form.append('file',file);
 const response=await fetch('/cgi-bin/cgi-upload',{method:'POST',body:form,signal:AbortSignal.timeout(300000)});
 const text=await response.text();let result={};try{result=JSON.parse(text);}catch{}
 if(!response.ok||result.failure||result.error)throw new Error(`Upload failed: ${result.message||result.error||(Array.isArray(result.failure)?result.failure.join(' '):'')||`HTTP ${response.status}`}`);
 return result;
}
async function downloadBackend(action,values={}){
 const response=await fetch('/cgi-bin/orbit-admin',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sid:state.sid,action,...values}),signal:AbortSignal.timeout(120000)});
 const type=response.headers.get('Content-Type')||'';
 if(!response.ok||type.includes('json')){const r=await response.json().catch(()=>({}));throw new Error(r.error||`HTTP ${response.status}`);}
 const name=/filename="([^"]+)"/.exec(response.headers.get('Content-Disposition')||'')?.[1]||'orbit-download';
 download(name,await response.arrayBuffer(),type);
}
async function pollCapture(){
 if(state.capturePolling)return;state.capturePolling=true;
 try{for(let i=0;i<70;i++){
  await new Promise(r=>setTimeout(r,2000));
  try{state.data.captureStatus=await backend('capture_status');}catch{break;}
  if(state.page==='diagnostics'&&state.tabs.diagnostics==='capture'&&!$('#page').contains(document.activeElement))render();
  if(!state.data.captureStatus.running)break;
 }}finally{state.capturePolling=false;}
}

function render(){
 const data=pages[state.page]||pages.overview;
 $('#navigation').innerHTML=groups.map(g=>`<div class="nav-label">${g}</div>${Object.entries(pages).filter(([,p])=>p[2]===g).map(([id,p])=>`<a class="nav-item ${id===state.page?'active':''}" href="#${id}" ${id===state.page?'aria-current="page"':''}><span class="nav-icon">${icon(p[0])}</span>${p[1]}${id==='clients'&&state.authenticated?`<span class="nav-count">${clients().length}</span>`:''}</a>`).join('')}`).join('');
 $('#crumb-icon').innerHTML=icon(data[0]);$('#crumb-group').textContent=data[2];$('#breadcrumb').textContent=data[1];$('#eyebrow').textContent=data[2];$('#page-title').textContent=data[3];$('#page-description').textContent=data[4];
 if($('#page-actions').dataset.page!==state.page){$('#page-actions').dataset.page=state.page;$('#page-actions').innerHTML=state.page==='overview'?link('Open diagnostics','#diagnostics','arrowRight').replace('text-link','button quiet compact'):state.page==='clients'?`<span class="search-wrap">${icon('search')}<input id="client-search" class="table-filter" aria-label="Search clients" placeholder="Find a device" value="${h(state.search)}"></span>`:'';}
 if(!state.authenticated)return;
 const b=state.data.board;if(b){$('#device-name').textContent=b.hostname||'AX3000C';$('#device-address').textContent=`${address()} · ${firmware()}`;}
 const view={overview,wifi,clients:clientsView,network,firewall,diagnostics,system};
 for(const k in tableSeq)delete tableSeq[k];
 try{$('#page').innerHTML=(['wifi','network','firewall','system','diagnostics'].includes(state.page)?lastAppliedBar():'')+view[state.page]();}catch(error){$('#page').innerHTML=banner(`This view could not load: ${h(error.message)}`,true);console.error(error);}
 const errors=Object.entries(state.errors);if(errors.length)$('#page').insertAdjacentHTML('afterbegin',banner(`Some data is unavailable: ${errors.map(([k,v])=>`${h(k)} (${h(v)})`).join(' · ')}`,true));
 updateDraftBar();updatePending();
}
function sample(){
 const now=Date.now(),previous=state.previous,ports={};
 for(const name of ['eth0','eth1','br-lan']){
  const p=state.data[name==='br-lan'?'bridge':name]?.statistics||{},prev=previous?.ports[name];
  ports[name]=prev&&now>previous.time&&Number(p.rx_bytes)>=prev.rx&&Number(p.tx_bytes)>=prev.tx?{rx:(p.rx_bytes-prev.rx)*1000/(now-previous.time),tx:(p.tx_bytes-prev.tx)*1000/(now-previous.time)}:{rx:null,tx:null};
 }
 const times=state.data.cpu?.times;
 if(previous?.cpu&&times){const delta=times.reduce((a,b,i)=>a+Number(b)-Number(previous.cpu[i]||0),0),idle=times[3]-previous.cpu[3]+times[4]-previous.cpu[4];state.cpu=delta>0?Math.max(0,Math.min(100,(delta-idle)*100/delta)):null;}
 state.history.push({time:now,ports,cpu:state.cpu});state.history=state.history.slice(-80);
 state.previous={time:now,cpu:times,ports:Object.fromEntries(['eth0','eth1','br-lan'].map(n=>{const p=state.data[n==='br-lan'?'bridge':n]?.statistics||{};return [n,{rx:p.rx_bytes,tx:p.tx_bytes}];}))};
}
// Recorded traffic: the firmware ships collectd (interface + rrdtool plugins,
// RAM-backed /tmp/rrd) and a reader, data_repo.interface.stats getRealtimeStats,
// that nothing in the stock UI calls. Found with REA in libinf_stats.so: it
// reads DataDir and Hostname from /tmp/collectd.conf and fetches
// <DataDir>/<Hostname>/interface-<dev>/if_octets.rrd, replying
// {<dev>:{result:[{timestamp,rx,tx}]}} in bytes per second (unknown -> 0).
const REC_IFACES=[['eth0','eth0 · uplink port'],['eth1','eth1 · LAN port'],['ath0','ath0 · 2.4 GHz clients'],['ath1','ath1 · 5 GHz clients'],['br-lan','br-lan · access point itself']];
const REC_RANGES=[[2,'Last minute'],[60,'Last 30 minutes'],[3600,'Last 30 hours'],[86400,'Last 30 days']];
const recSaved=()=>cfg('collectd','interface').enable==='1'&&cfg('collectd','rrdtool').enable==='1';
const recDraft=()=>val('collectd','interface','enable','0')==='1'&&val('collectd','rrdtool','enable','0')==='1';
function stageRecording(on){
 if(!state.config.collectd)throw new Error('The recorder settings could not be read. Reinstall Orbit to update its permissions.');
 if(on){
  setChange('collectd','interface','enable','1','Traffic history · interface counters');
  setChange('collectd','interface','IgnoreSelected','0','Traffic history · record only the listed interfaces');
  setChange('collectd','interface','Interface',REC_IFACES.map(x=>x[0]),'Traffic history · interfaces');
  setChange('collectd','rrdtool','enable','1','Traffic history · RAM database');
 }else{
  setChange('collectd','interface','enable','0','Traffic history · interface counters');
  setChange('collectd','rrdtool','enable','0','Traffic history · RAM database');
 }
}
async function loadRecorded(){
 const r=state.rec;if(r.loading)return;r.loading=true;
 try{
  const reply=await api('data_repo.interface.stats','getRealtimeStats',{dsType:'DERIVE',cf:'AVERAGE',resolution:r.res,device:[r.dev],startTime:0,endTime:0},20000);
  let rows=list(reply?.[r.dev]?.result).map(x=>({t:Number(x.timestamp),rx:Number(x.rx)||0,tx:Number(x.tx)||0}));
  // Unknown rows read as zero: trim the span before recording started and the unfinished last step.
  while(rows.length&&!rows[0].rx&&!rows[0].tx)rows.shift();
  if(rows.length&&!rows.at(-1).rx&&!rows.at(-1).tx)rows.pop();
  r.data={dev:r.dev,res:r.res,rows};r.error='';
 }catch(error){r.data=null;r.error=error.message;}
 finally{r.time=Date.now();r.loading=false;if(state.page==='diagnostics')render();}
}
function recordedPanel(){
 // While a settings confirmation is pending the applied draft is the live state.
 const r=state.rec,applying=state.pending?.kind==='settings',on=applying?recDraft():recSaved(),staged=!applying&&recDraft()!==on;
 const select=(id,opts,cur,label)=>`<select id="${id}" aria-label="${label}" class="table-filter">${opts.map(([v,l])=>`<option value="${h(v)}" ${String(v)===String(cur)?'selected':''}>${h(l)}</option>`).join('')}</select>`;
 if(!state.config.collectd)return panel('Recorded traffic','Kept by the access point',`<div class="empty-state">${icon('info')}<span>The recorder settings could not be read. Reinstall Orbit to update its permissions.</span></div>`,'','','clock');
 if(!on)return panel('Recorded traffic','Kept by the access point, even while this page is closed',`<div class="empty-state stacked">${icon('clock')}<span>${staged?'Recording is staged in your draft. Review and apply it to start.':'The firmware has a built-in traffic recorder that is switched off. Turn it on to keep per-interface history for up to 30 days, at 1-second sampling. It records the two Ethernet ports, both Wi-Fi radios and the bridge.'}</span>${staged?btn('Review changes','rec-review','compact'):btn('Record traffic history','rec-enable','compact','','activity')}</div><p class="mini-info panel-note">The history is stored in memory (about 100 KB), so it starts again after every restart or power loss. Recording uses a little CPU. You can turn it off here at any time.</p>`,'','','clock');
 const fresh=r.data&&r.data.dev===r.dev&&r.data.res===r.res;
 if(!r.loading&&(!fresh&&!r.error||Date.now()-r.time>Math.max(15000,r.res*1000)))setTimeout(loadRecorded,0);
 let body;
 if(r.error&&!fresh)body=`<div class="empty-state">${icon('info')}<span>No recorded samples yet${/Invalid|Not found/i.test(r.error)?'':` (${h(r.error)})`}. The recorder writes its first values a few seconds after it starts.</span></div>`;
 else if(!fresh)body='<div class="loading-state"><span class="spinner"></span>Reading recorded traffic…</div>';
 else if(!r.data.rows.length)body=`<div class="empty-state">${icon('info')}<span>Nothing recorded for this window yet.</span></div>`;
 else{
  const rows=r.data.rows,sum=k=>rows.reduce((a,x)=>a+x[k]*r.res,0),peak=k=>Math.max(...rows.map(x=>x[k]));
  const series=[{name:'Received by AP',values:rows.map(x=>x.rx)},{name:'Sent by AP',values:rows.map(x=>x.tx)}];
  const when=t=>{const d=new Date(t*1000);return r.res>=86400?d.toLocaleDateString():r.res>=3600?d.toLocaleString([], {weekday:'short',hour:'2-digit',minute:'2-digit'}):d.toLocaleTimeString();};
  body=`<div class="chart-summary"><div><small>Received</small><strong class="down">${bytes(sum('rx'))}</strong></div><div><small>Sent</small><strong class="up">${bytes(sum('tx'))}</strong></div><div><small>Peak in / out</small><strong>${bytes(peak('rx'),true)} · ${bytes(peak('tx'),true)}</strong></div></div>${svgChart(series,{format:v=>bytes(v,true)})}<div class="legend-meta"><span>${h(when(rows[0].t))}</span><span>${h(when(rows.at(-1).t))} · average per ${h({2:'2 seconds',60:'minute',3600:'hour',86400:'day'}[r.res])}</span></div>`;
 }
 const head=`${select('rec-dev',REC_IFACES,r.dev,'Recorded interface')}${select('rec-res',REC_RANGES,r.res,'Recorded time range')}`;
 return panel('Recorded traffic','Kept by the access point in memory; starts again after a restart',body+`<div class="row-between rec-foot"><p class="mini-info">History restarts with the device (up ${h(duration(Number(state.data.info?.uptime)||0))}). ${r.dev==='br-lan'?'The bridge counts only traffic to and from the access point itself. ':''}Hardware offload can delay port counters.</p>${applying?badge('Awaiting confirmation','warn'):staged?badge('Change staged','warn'):btn('Stop recording','rec-disable','quiet compact','','x')}</div>`,head,'','clock');
}
function pageFormDirty(){
 return $$('#page input[type=file]').some(f=>f.files?.length)||$$('#page form').some(form=>[...form.elements].some(e=>e.type==='checkbox'||e.type==='radio'?e.checked!==e.defaultChecked:e.tagName==='SELECT'?[...e.options].some(o=>o.selected!==o.defaultSelected):'defaultValue' in e&&e.type!=='submit'&&e.type!=='button'&&e.value!==e.defaultValue));
}
function liveView(){return state.page==='overview'||state.page==='clients'&&!['blocked','connections'].includes(state.tabs.clients)||state.page==='diagnostics'&&(state.tabs.diagnostics||'health')==='health';}
async function refreshHistory(){
 try{state.data.temperatureHistory=await api('data_repo.device_info.temperature','getTemperatureHistory',{name:state.sensor,limit:60});if(state.page==='diagnostics')render();}catch(error){toast(error.message,true);}
}
async function refresh(full=false){
 if(!state.authenticated||state.loading||state.applying)return;
 state.loading=true;$('#refresh-button').disabled=true;
 const tasks={
  info:()=>api('system','info'),cpu:()=>api('oui.system','cpu_time'),sensors:()=>api('data_repo.device_info.temperature','getSensorStatus'),
  radios:()=>api('network.wireless','status'),interfaces:()=>api('network.interface','dump'),
  bridge:()=>api('network.device','status',{name:'br-lan'}),eth0:()=>api('network.device','status',{name:'eth0'}),eth1:()=>api('network.device','status',{name:'eth1'}),
  clients24:()=>api('iwinfo','assoclist',{device:'ath0'}),clients5:()=>api('iwinfo','assoclist',{device:'ath1'}),
  radio24:()=>api('iwinfo','info',{device:'ath0'}),radio5:()=>api('iwinfo','info',{device:'ath1'}),neighbors:()=>api('oui.network','arp_table'),dataElements:()=>api('data_repo.data_element','get'),topology:()=>api('network','topology'),conntrack:()=>api('oui.network','conntrack_count')
 };
 if(full){
  Object.assign(tasks,{board:()=>api('system','board'),leases:()=>api('oui.network','dhcp_leases'),routes:()=>api('oui.network','routes'),services:()=>api('service','list'),startup:()=>api('oui.system','init_list'),reboots:()=>api('reboot','history'),upgrades:()=>api('firmware','history'),temperatureHistory:()=>api('data_repo.device_info.temperature','getTemperatureHistory',{name:state.sensor,limit:60}),maintenance:()=>backend('status'),scheduleList:()=>backend('schedule_list'),disk:()=>api('oui.system','diskfree'),speedtests:()=>api('speedtest','history'),linkHistory:()=>api('data_repo.interface.link','getHistory',{}),
   lanstatus:()=>api('data_repo.weboui','lanstatus'),wifiadv:()=>api('data_repo.weboui','wifiadv_get'),easymesh:()=>api('network.wireless.easymesh','get'),speedCfg:()=>api('data_repo.weboui','speedtest_get'),
   routes4cfg:()=>api('aei-route','get'),routes6cfg:()=>api('aei-route6','get'),opmode:()=>api('op-mode','get'),alg:()=>api('alg','get'),upnpd:()=>api('data_repo.weboui','upnpd_get'),ddns:()=>api('ddns','get'),
   portfwd:()=>api('data_repo.weboui','portfwd_get'),dmz:()=>api('data_repo.weboui','dmz_get'),parental:()=>api('data_repo.weboui','parentctrl_get'),website:()=>api('data_repo.weboui','websitefilter_get'),dhcpres:()=>api('data_repo.weboui','dhcp_reservation_get'),remoteweb:()=>api('remote-gui','get'),captureStatus:()=>backend('capture_status'),nameList:()=>backend('names_get')});
  for(const [i,device] of ['ath0','ath1'].entries()){tasks[i?'channels5':'channels24']=()=>api('iwinfo','freqlist',{device});tasks[i?'powers5':'powers24']=()=>api('iwinfo','txpowerlist',{device});}
  for(const config of ['wireless','network','system','firewall','dhcp','ezmesh','repacd','aeiRebootTimer','aeiWiFiTimer','ddns','collectd'])tasks[`config:${config}`]=()=>api('uci','get',{config});
 }
 const results=await pool(tasks,3);
 for(const [key,result] of Object.entries(results)){
  // Optional extras never raise the page-wide warning; their panels explain.
  if(optionalData.has(key)){if(result.error){state.optional[key]=result.error;continue;}delete state.optional[key];}
  else if(result.error){state.errors[key]=result.error;continue;}
  delete state.errors[key];
  if(key.startsWith('config:'))state.config[key.slice(7)]=result.value.values||{};
  else if(key==='scheduleList')state.schedules=result.value.schedules||[];
  else if(key==='nameList')state.names=result.value.names&&!Array.isArray(result.value.names)?result.value.names:{};
  else state.data[key]=result.value;
 }
 // Query active extra/guest VAPs too; dedicated mesh and monitor VAPs are
 // excluded by their saved section identity and BSS type.
 const extras=Object.entries(state.data.radios||{}).flatMap(([radio,r])=>list(r.interfaces).filter(v=>v.config?.mode==='ap'&&!primary.includes(v.section)&&v.section!=='cfg0c3579'&&cfg('wireless',v.section).MapBSSType!=='64').map(v=>({...v,bandLabel:radio==='wifi0'?'2.4 GHz':'5 GHz'})));
 const extraResults=await pool(Object.fromEntries(extras.map(v=>[v.ifname,()=>api('iwinfo','assoclist',{device:v.ifname})])),3);
 state.data.extraClients=extras.flatMap(v=>list(extraResults[v.ifname]?.value?.results).map(c=>({...c,bandLabel:v.bandLabel,ssid:v.config.ssid})));
 state.loading=false;$('#refresh-button').disabled=false;
 if(results.info?.error){markConnection('Reconnecting…',false);if(/Permission denied/.test(results.info.error)&&!state.pending)await authenticate();}
 else{sample();markConnection('Connected locally');$('#footer-info').textContent=`Updated ${new Date().toLocaleTimeString()} · ${firmware()}`;}
 const typing=$('#page').contains(document.activeElement)&&document.activeElement.matches('input,select,textarea');
 if(!pageFormDirty()&&(full&&!typing||liveView()&&!$('#page').contains(document.activeElement)))render();
}

function displayChange(row,value){
 if(row.secret)return value?'•••••••• (hidden)':'Unchanged / unset';
 if(row.config==='wireless'&&row.option==='txpower'&&value!==undefined&&value!=='')return `${Number(value)/100} dBm`;
 if(row.option==='.create')return value?`${value.type}: ${Object.entries(value.values).map(([k,v])=>`${k}=${/key|password/i.test(k)?'••••••••':list(v).join(', ')}`).join(' · ')}`:'Not present';
 if(row.option==='.delete')return value?'Existing owner rule':'Removed';
 return Array.isArray(value)?value.join(', '):value===undefined||value===''?'Firmware default / unset':String(value);
}
function review(){
 if(state.pending)return toast('Finish the current confirmation window first.',true);
 const rows=draft.list();if(!rows.length)return;
 const openNets=[...primary,...guest].filter(s=>val('wireless',s,'disabled','0')!=='1'&&String(val('wireless',s,'encryption',''))==='none'&&draft.changes.has(`wireless/${s}/encryption`));
 const problems=guest.filter(s=>val('wireless',s,'disabled')!=='1'&&cfg('wireless',s).disabled==='1'&&['12345678','1234567890','password'].includes(val('wireless',s,'key'))).map(s=>`Set a new password before enabling the ${s===guest[0]?'2.4':'5'} GHz extra SSID; its saved password is a common factory default.`);
 const dialog=$('#review-dialog');$('#review-content').innerHTML=`<div class="eyebrow">Review</div><h2>${rows.length} change${rows.length===1?'':'s'} ready</h2><p>They are applied together. Reconnect and choose <strong>Keep changes</strong> within 90 seconds. The router restores the previous configuration if you do not confirm.</p>${openNets.length?`<p class="error-text">${h(openNets.length)} network${openNets.length===1?' becomes':'s become'} open: anyone nearby can join without a password and read unencrypted traffic.</p>`:''}${problems.map(x=>`<p class="error-text">${h(x)}</p>`).join('')}${rows.map(row=>`<div class="change-item"><strong>${h(row.label)}</strong><small>${h(row.config)} / ${h(row.section)} / ${h(row.option)}</small><div class="diff"><del>${h(displayChange(row,row.oldValue))}</del>${icon('arrowRight')}<ins>${h(displayChange(row,row.newValue))}</ins></div>${row.error?`<p class="error-text">${h(row.error)}</p>`:''}</div>`).join('')}<p class="mini-info">Network and Wi-Fi changes may interrupt this connection. If the management IP changes, use the recovery banner’s reconnect button to carry this session to the new address.</p><div class="modal-actions">${btn('Back to editing','review-cancel','quiet')}${btn('Apply with 90-second rollback','apply','primary',rows.some(x=>x.error)||problems.length?'disabled':'')}</div>`;dialog.showModal();
}
 function setPending(value){
 const proto=val('network','lan','proto'),newIP=val('network','lan','ipaddr');
 state.pending={...value,sid:state.sid,...(value.kind==='settings'&&proto==='static'&&validIPv4(newIP)&&newIP!==location.hostname?{reconnect:newIP}:{} )};
 sessionStorage.setItem('orbit_pending',JSON.stringify(state.pending));updatePending();
}
// After "Keep changes" the exact reverse of the kept draft is remembered in
// this browser, so it can be staged later and applied with the usual
// 90-second rollback. Only Orbit's reviewed drafts are covered.
function rememberApplied(rows){
 if(!rows.length)return;
 const inverse=rows.map(r=>r.option==='.create'?{config:r.config,section:r.section,option:'.delete',oldValue:meaningful(r.newValue.values),newValue:undefined,label:`Remove ${r.label}`}
  :r.option==='.delete'?{config:r.config,section:r.section,option:'.create',oldValue:undefined,newValue:{type:cfg(r.config,r.section)['.type'],values:r.oldValue},label:`Restore ${r.label}`}
  :{config:r.config,section:r.section,option:r.option,oldValue:r.newValue,newValue:r.oldValue,label:r.label}).reverse();
 if(inverse.some(r=>r.option==='.create'&&!r.newValue.type))return;
 localStorage.setItem('orbit_last_applied',JSON.stringify({time:Date.now(),count:rows.length,rows:inverse}));
}
function lastApplied(){try{const v=JSON.parse(localStorage.getItem('orbit_last_applied')||'null');return v&&Date.now()-v.time<7*86400000?v:null;}catch{return null;}}
function stageLastRevert(){
 const last=lastApplied();if(!last)throw new Error('There is no kept change to revert.');
 if(state.pending)throw new Error('Finish the confirmation window first.');
 if(draft.list().length)throw new Error('Apply or discard the current draft first.');
 for(const r of last.rows){draft.set(r.config,r.section,r.option,r.oldValue,r.newValue,`Revert · ${r.label}`);const row=draft.changes.get([r.config,r.section,r.option].join('/'));if(row&&(/key|password|Override/i.test(r.option)))row.secret=true;}
 updateDraftBar();render();$('#review-button').click();
}
function lastAppliedBar(){
 const last=lastApplied();if(!last||state.pending||draft.list().length)return '';
 return `<div class="last-change"><span class="last-icon">${icon('refresh')}</span><div><strong>Kept ${h(new Date(last.time).toLocaleString())}</strong><small>${last.count} setting${last.count===1?'':'s'}. Reverting stages the previous values for review, with the 90-second rollback.</small></div>${btn('Revert…','last-revert','compact','','refresh')}${btn('Dismiss','last-dismiss','quiet compact')}</div>`;
}
function clearPending(){state.pending=null;sessionStorage.removeItem('orbit_pending');$('#pending-banner').hidden=true;}
function updatePending(){
 const p=state.pending,el=$('#pending-banner');
 $$('#page [data-config], #rule-form button[type="submit"], #schedule-form button[type="submit"], #page [data-action="guest-plan"]').forEach(x=>x.disabled=!!p);
 if(!p){el.hidden=true;return;}
 const seconds=Math.max(0,Math.ceil((p.deadline-Date.now())/1000));el.hidden=false;
 el.innerHTML=`<div><strong>${p.kind==='ssh'?'Temporary SSH window':seconds?'Waiting for your confirmation':'Confirmation window ended'} · <span class="pending-count">${clock(seconds)}</span></strong><p>${p.kind==='ssh'?'SSH will close and its temporary firewall settings will be restored automatically.':seconds?'Reconnect after any interruption, then keep or undo the settings. Closing this tab lets the router roll them back.':'Reading the saved state again. A lost confirmation reply may require checking the resulting settings.'}</p></div><div class="rules-actions">${p.reconnect?btn('Reconnect at new address','reconnect','quiet'):''}${p.kind==='ssh'?btn('Close SSH now','ssh-close','quiet'):btn('Undo now','rollback','quiet')}${p.kind==='settings'&&seconds?btn('Keep changes','confirm','primary'):''}</div>`;
 if(seconds===0&&!state.pendingChecking){state.pendingChecking=true;setTimeout(async()=>{const late=Date.now()-p.deadline>60000;try{const status=await backend('status');if((status.active||status.configuration_pending)&&!late)return;if(p.kind==='settings')for(const config of p.configs||[])await rpc(p.sid,'uci','revert',{config}).catch(()=>{});clearPending();draft.clear();await refresh(true);toast('Confirmation window finished. The displayed configuration has been read again.');}catch(error){
  // A reboot or expired session invalidates the window's session for good.
  if(error.code===6||late||/Admin login required/.test(error.message)){clearPending();draft.clear();if(!await authenticate())return;await refresh(true);toast('The confirmation window ended while this page was disconnected. Check the settings shown.');}}finally{state.pendingChecking=false;}},5500);}
}
async function confirmAction(title,description,callback,{typed=null,onCancel=null,prompt=null}={}){
 const dialog=$('#action-dialog'),input=$('#action-input'),ok=$('#action-confirm');
 $('#action-title').textContent=title;$('#action-description').textContent=description;dialog.returnValue='';
 input.hidden=!typed&&!prompt;input.value=prompt?.value||'';input.maxLength=prompt?.maxlength||64;input.placeholder=typed?`Type ${typed} to confirm`:prompt?.placeholder||'';ok.disabled=!!typed;input.oninput=()=>{if(typed)ok.disabled=input.value.trim()!==typed;};
 input.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();if(!ok.disabled)dialog.close('confirm');}};
 dialog.showModal();if(typed||prompt){input.focus();input.select();}
 dialog.addEventListener('close',async()=>{if(dialog.returnValue==='confirm'&&(!typed||input.value.trim()===typed)){try{await callback(input.value);}catch(error){toast(error.message,true);}}else if(onCancel){try{await onCancel();}catch{}}},{once:true});
}
async function verifyAdmin(current){
 // This firmware ends the previous admin session on login, so the verifying
 // session becomes Orbit's session.
 const result=await rpc('','session','login',{username:'admin',password:current,timeout:1800}).catch(()=>null);
 if(!result?.ubus_rpc_session)throw new Error('The current admin password is not correct.');
 state.sid=result.ubus_rpc_session;sessionStorage.setItem('orbit_sid',state.sid);
}
function checkNewPassword(data){
 if(data.password!==data.confirm)throw new Error('The new passwords do not match.');
 if(new TextEncoder().encode(data.password).length<8||data.password.length>63||/[\x00-\x1f\x7f]/.test(data.password))throw new Error('Use 8–63 characters without control characters.');
}
async function saveRoutes(v6,rows){
 if(state.pending)throw new Error('Finish the confirmation window first.');
 const r=await api(v6?'aei-route6':'aei-route','set',{data:rows.map(x=>({index:String(x.index),Network:x.Network,[v6?'Prefix':'Netmask']:v6?x.Prefix:x.Netmask,Gateway:x.Gateway}))},60000);
 if(r?.status===false)throw new Error('The firmware rejected the route list.');
 state.data[v6?'routes6cfg':'routes4cfg']=await api(v6?'aei-route6':'aei-route','get');render();
}
function download(name,data,type='text/plain'){const a=document.createElement('a'),url=URL.createObjectURL(new Blob([data],{type}));a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
async function loadLog(){
 const el=$('#log-output');if(el)el.textContent='Reading…';
 try{const response=await fetch('/cgi-bin/owner-diagnostics',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sid:state.sid,view:state.logTab}),signal:AbortSignal.timeout(12000)});if(!response.ok)throw new Error(`Log request returned HTTP ${response.status}`);state.log=await response.text();if($('#log-output'))$('#log-output').textContent=state.log;}
 catch(error){state.log=error.message;if($('#log-output'))$('#log-output').textContent=error.message;toast(error.message,true);}
}
async function runScan(band){
 if(state.scanning!==null)return;
 state.scanning=band;render();
 try{state.scan[band]={time:Date.now(),results:list((await api('iwinfo','scan',{device:band?'ath1':'ath0'},30000)).results)};}
 catch(error){toast(`Scan failed: ${error.message}`,true);}
 finally{state.scanning=null;if(state.page==='wifi')render();}
}
// The firmware's speedtest.running reads /tmp/speedtest.json and answers
// res=1 when that file is missing, which is also the case after every
// restart. Whether a test is really running is decided by the process.
const speedtestProcess=async()=>(await backend('speedtest_state',{},10000)).running===true;
async function runSpeedtest(){
 if(state.pending)throw new Error('Finish the confirmation window first.');
 if(await speedtestProcess())throw new Error('A speed test is already running.');
 await api('speedtest','start',{},20000);state.speedtest={running:true};render();
 const started=Date.now(),deadline=started+150000;
 try{
  while(Date.now()<deadline){
   await new Promise(r=>setTimeout(r,2500));
   const s=await api('speedtest','running');state.speedtest={running:s.res===1,server:s.sv,dn:s.dn,up:s.up};
   if(state.page==='diagnostics'&&!$('#page').contains(document.activeElement))render();
   if(s.res!==1)break;
   // The test program exited without writing a result: stop waiting.
   if(Date.now()-started>8000&&!await speedtestProcess())break;
  }
  state.data.speedtests=await api('speedtest','history');toast('Speed test finished.');
 }finally{state.speedtest=null;if(state.page==='diagnostics')render();}
}
async function copyText(text){
 if(navigator.clipboard&&window.isSecureContext)return navigator.clipboard.writeText(text);
 // Plain-HTTP pages have no async clipboard; use a temporary selection.
 const area=document.createElement('textarea');area.value=text;area.setAttribute('readonly','');area.style.cssText='position:fixed;opacity:0;top:0;left:0';document.body.append(area);area.select();
 const ok=document.execCommand('copy');area.remove();if(!ok)throw new Error('Copy is blocked by this browser. Use Show and copy it manually.');
}
// Tailscale (Administration -> Remote access). The runner keeps the binary in
// RAM and downloads the pinned, checksum-verified release after a restart.
const TS_CGNAT='100.64.0.0/10';
// cjson sends empty lists as {}; only real arrays count.
const arr=v=>Array.isArray(v)?v:[];
async function loadTailscale(){
 if(state.tsLoading)return;state.tsLoading=true;
 try{state.data.tsStatus=await backend('tailscale_status',{},20000);state.tsError='';}
 catch(error){state.tsError=error.message;}
 finally{state.tsTime=Date.now();state.tsLoading=false;if(state.page==='system'&&state.tabs.system==='remote')render();}
}
function tsFirewall(){
 const fw=state.config.firewall||{},zone=fw.orbit_ts,fwd=fw.orbit_ts_lan;
 const lanZone=entries('firewall').find(([,r])=>r['.type']==='zone'&&list(r.network).includes('lan'));
 const masq=lanZone&&lanZone[1].masq==='1'&&(!list(lanZone[1].masq_src).length||list(lanZone[1].masq_src).includes(TS_CGNAT));
 return {ready:!!(zone&&fwd&&masq),partial:!!(zone||fwd),lanZone};
}
function stageTsFirewall(on){
 if(state.pending)throw new Error('Finish the confirmation window first.');
 const f=tsFirewall();if(!f.lanZone)throw new Error('The LAN firewall zone was not found.');
 const [zoneId,zone]=f.lanZone,src=list(zone.masq_src);
 if(on){
  if(!cfg('firewall','orbit_ts')['.type'])draft.set('firewall','orbit_ts','.create',undefined,{type:'zone',values:{name:'tailscale',device:['tailscale0'],input:'ACCEPT',output:'ACCEPT',forward:'REJECT'}},'Tailscale zone (tailscale0)');
  if(!cfg('firewall','orbit_ts_lan')['.type'])draft.set('firewall','orbit_ts_lan','.create',undefined,{type:'forwarding',values:{src:'tailscale',dest:zone.name}},'Forward tailnet traffic to the home network');
  if(zone.masq!=='1'){setChange('firewall',zoneId,'masq','1','Translate tailnet addresses on the LAN');setChange('firewall',zoneId,'masq_src',[TS_CGNAT],'Limit translation to tailnet addresses');}
  else if(src.length&&!src.includes(TS_CGNAT))setChange('firewall',zoneId,'masq_src',[...src,TS_CGNAT],'Include tailnet addresses in LAN translation');
 }else{
  for(const id of ['orbit_ts_lan','orbit_ts'])if(cfg('firewall',id)['.type'])draft.set('firewall',id,'.delete',meaningful(cfg('firewall',id)),undefined,`Remove ${id}`);
  if(src.includes(TS_CGNAT)){const rest=src.filter(x=>x!==TS_CGNAT);
   if(rest.length)setChange('firewall',zoneId,'masq_src',rest,'LAN translation without tailnet addresses');
   else{setChange('firewall',zoneId,'masq_src',undefined,'Remove tailnet-only translation list');setChange('firewall',zoneId,'masq',undefined,'Remove LAN translation added for Tailscale');}}
 }
 updateDraftBar();render();$('#review-button').click();
}
function remotePanel(){
 const t=state.data.tsStatus,busyNow=t&&(/^downloading/.test(t.progress||'')||t.wanted&&!t.daemon||t.state==='NeedsLogin'||t.state==='Starting');
 if(!state.tsLoading&&(!t&&!state.tsError||Date.now()-(state.tsTime||0)>(busyNow?3000:15000)))setTimeout(loadTailscale,0);
 if(!t)return panel('Tailscale','Private remote access through your tailnet',state.tsError?`<div class="empty-state">${icon('alert')}<span>${h(state.tsError)}</span></div>`:'<div class="loading-state"><span class="spinner"></span>Reading Tailscale status…</div>','','','globe');
 const downloading=/^downloading/.test(t.progress||''),failed=t.progress==='failed',latest=t.latest;
 const [label,kind]=!t.pinned?['Not installed','neutral']:downloading?['Downloading…','warn']:failed&&!t.daemon?['Download failed','danger']:!t.daemon?(t.wanted?['Starting…','warn']:[t.binary?'Stopped':'Stopped · not in memory','neutral']):t.state==='Running'?['Connected','']:t.state==='NeedsLogin'?['Sign-in needed','warn']:[t.state||'Starting…','warn'];
 const self=t.self||{},ip=arr(self.ips).find(x=>x.includes('.'));
 const canUpdate=latest&&(!t.pinned||latest.version!==t.pinned);
 const actions=[
  btn('Check for updates','ts-check','quiet compact','','refresh'),
  canUpdate?btn(t.pinned?`Update to ${h(latest.version)}`:`Install ${h(latest.version)}`,'ts-install','compact',downloading?'disabled':'','download'):'',
  t.pinned?(t.wanted?btn('Stop','ts-run','danger compact','data-on="0"','x'):btn(t.binary?'Start':'Start (downloads 37 MB)','ts-run','primary compact','data-on="1"','power')):'',
  t.daemon&&t.state==='NeedsLogin'?btn('Sign in…','ts-login','primary compact','','external'):'',
  t.daemon&&t.state==='Running'?btn('Sign out','ts-logout','quiet compact','','logout'):''
 ].join('');
 const details=`<div class="detail-list">${detail('Status',badge(label,kind))}${t.state==='Running'?detail('Tailnet address',`<span class="mono">${h(ip||'—')}</span>`)+detail('Name',h(self.dns?self.dns.replace(/\.$/,''):self.name||'—'))+detail('Other devices',h(t.peers??0)):''}${detail('Installed version',h(t.pinned||'—'))}${t.binary&&t.binary!==t.pinned?detail('Running version',h(t.binary)):''}${detail('Latest release',latest?`${h(latest.version)} <small class="muted">checked ${h(new Date(latest.checked*1000).toLocaleString())}</small>`:'Not checked')}</div>`;
 const health=arr(t.health).length?`<div class="advice">${icon('info')}<span>${arr(t.health).slice(0,3).map(h).join('<br>')}</span></div>`:'';
 const boot=t.pinned?`<div class="field-row"><div><h4>Start at boot</h4><p>Downloads the installed version again after every restart (about 37 MB) and reconnects.</p></div><label class="toggle"><input type="checkbox" id="ts-autostart" aria-label="Start Tailscale at boot" ${t.autostart?'checked':''}><span class="toggle-track"></span></label></div>`:'';
 const main=panel('Tailscale','Private remote access through your tailnet',`${details}${health}<div class="modal-actions start">${actions}</div>${boot}<p class="mini-info">Tailscale runs from memory (about 70 MB for its two programs, plus working memory), so it never fills the small settings flash. Stopping it removes the programs from memory; starting it downloads them again. Each download is checked against the checksum Tailscale publishes, and a restart downloads only the version you installed.</p>`,'','','globe');
 const f=tsFirewall(),shared=arr(t.routes).includes(t.lan);
 const share=panel('Home network access','Reach other devices at home from your tailnet',`${banner('Anyone you allow in your tailnet can open this access point’s admin pages. Sharing the home network also lets them reach your other devices. Limit access with Tailscale’s access controls.',true)}<div class="detail-list">${detail('Home network',h(t.lan||'—'))}${detail('Firewall forwarding',f.ready?badge('Allowed'):badge(f.partial?'Incomplete':'Not set up','neutral'))}${detail('Advertised to tailnet',shared?badge('Yes'):badge('No','neutral'))}</div><div class="modal-actions start">${f.ready?btn('Remove forwarding…','ts-fw-off','quiet compact','','x'):btn('Allow forwarding…','ts-fw-on','compact','','shield')}${t.daemon&&t.state==='Running'?(shared?btn('Stop sharing','ts-share','quiet compact','data-on="0"'):btn('Share home network','ts-share','compact',`data-on="1" ${f.ready?'':'disabled title="Allow forwarding first"'}`,'network')):''}</div><p class="mini-info">Forwarding is a reviewed firewall change with the 90-second rollback. After sharing, approve the route in the Tailscale admin console. Reaching this access point’s own pages needs neither step. Exit-node use is not offered: this firmware cannot translate IPv6.</p>`,'','','network');
 return main+share;
}
// Local speed test (Diagnostics -> Speed test): a time-limited iperf3 server
// on the access point; devices run iperf3 against it and results show here.
async function loadIperf(){
 if(state.iperfLoading)return;state.iperfLoading=true;
 try{state.data.iperf=await backend('iperf_status',{},15000);state.iperfError='';}
 catch(error){state.iperfError=error.message;}
 finally{state.iperfTime=Date.now();state.iperfLoading=false;if(state.page==='diagnostics'&&state.tabs.diagnostics==='speed')render();}
}
const mbps=b=>Number.isFinite(b)?b>=1e9?`${(b/1e9).toFixed(2)} Gbps`:`${(b/1e6).toFixed(b>=1e8?0:1)} Mbps`:'—';
function localSpeedPanel(){
 const s=state.data.iperf,running=!!s?.running;
 if(!state.iperfLoading&&(!s&&!state.iperfError||Date.now()-(state.iperfTime||0)>(running?4000:30000)))setTimeout(loadIperf,0);
 const ip=s?.address||address(),left=running&&s.deadline?Math.max(0,Math.ceil((s.deadline-Date.now())/1000)):0;
 const cmd=(c,label)=>`<div class="cmd-row"><span class="muted small">${h(label)}</span><code class="mono">${h(c)}</code>${btn('Copy','copy-text','quiet compact',`data-text="${h(c)}"`,'file')}</div>`;
 const rows=arr(s?.results).map(r=>{
  const who=deviceLabel(r.client)||r.client||'—';
  const dir=r.bidir?'Both ways':r.reverse?'Download to device':'Upload from device';
  const speed=r.bidir?`${mbps(r.bps)} up<small>${mbps(r.bps_reverse)} down</small>`:mbps(r.bps);
  const extra=r.protocol==='UDP'?`${Number.isFinite(r.jitter_ms)?r.jitter_ms.toFixed(2)+' ms jitter':''}${Number.isFinite(r.lost_percent)?` · ${r.lost_percent.toFixed(1)}% lost`:''}`:Number.isFinite(r.retransmits)?`${r.retransmits} retransmits`:'';
  return [r.time?new Date(r.time*1000).toLocaleTimeString():'—',`${h(who)}<small class="mono">${h(r.client||'')}</small>`,h(dir),speed,`${h(r.protocol)} · ${h(r.streams??1)} stream${r.streams===1?'':'s'} · ${h(Math.round(r.duration||0))} s${extra?`<small>${h(extra)}</small>`:''}`];
 });
 const controls=running?`${badge(`Listening · ${clock(left)} left`)}${btn('Stop','iperf-stop','danger compact','','x')}`:`<span class="muted small">Open for</span>${[5,15,30].map(m=>btn(`${m} min`,'iperf-start','compact',`data-minutes="${m}"`,'bolt')).join('')}`;
 return panel('Test from your devices','Wi-Fi and wired speed between a device and this access point (iperf3)',
  `<div class="modal-actions start">${controls}</div>`+
  (running?`<div class="cmds">${cmd(`iperf3 -c ${ip}`,'Upload from device')}${cmd(`iperf3 -c ${ip} -R`,'Download to device')}${cmd(`iperf3 -c ${ip} -P 4 -t 20`,'Heavier: 4 streams, 20 s')}</div>`:'')+
  `<p class="mini-info">Run iperf3 on a phone or computer while the server is open: on Android or iPhone use an iPerf3 app; on a computer install iperf3. Results measure the link to the access point only, not your Internet speed. A test briefly uses most of the radio’s airtime.</p>`+
  (rows.length?table(['Time','Device','Direction','Speed','Test'],rows)+`<div class="modal-actions start">${btn('Clear results…','history-clear','quiet compact','data-kind="iperf" data-title="Local speed tests"','trash')}</div>`:''),
  '','','activity');
}
// Histories the owner can clear (Administration -> Maintenance).
async function loadHistories(){
 if(state.histLoading)return;state.histLoading=true;
 try{state.data.histories=await backend('history_info',{},15000);state.histError='';}catch(error){state.histError=error.message;}
 finally{state.histTime=Date.now();state.histLoading=false;if(state.page==='system'&&state.tabs.system==='maintenance')render();}
}
const HISTORIES=[
 ['speedtest','Internet speed tests','Results of the built-in speed test, including scheduled runs.'],
 ['iperf','Local speed tests','iperf3 results from your devices.'],
 ['traffic','Recorded traffic','The firmware recorder’s traffic history. Recording continues if it is on.'],
 ['logs','System and kernel logs','Also removes the plain-text login passwords the firmware writes to its log.'],
 ['restarts','Restart history','Power-loss (DGASP) and restart records used by the stability summary. One copy of the previous list is kept.'],
 ['firmware','Firmware history','Records of firmware updates. One copy of the previous list is kept.'],
 ['crashdumps','Firmware crash dumps','Core files the firmware saved after its own programs crashed, kept on flash.']
];
function historiesPanel(){
 const d=state.data.histories;
 if(!state.histLoading&&(!d&&!state.histError||Date.now()-(state.histTime||0)>60000))setTimeout(loadHistories,0);
 const size=(k,v)=>!v?'—':v.count===null||v.count===undefined?(v.kb!==undefined?bytes(v.kb*1024):'—'):k==='crashdumps'?`${v.count} file${v.count===1?'':'s'} · ${bytes((v.kb||0)*1024)}`:`${v.count} record${v.count===1?'':'s'}`;
 const rows=HISTORIES.map(([k,title,text])=>{const v=d?.[k];const empty=v&&(v.count===0||v.count===undefined&&!v.kb);
  return [`${h(title)}<small>${h(text)}</small>`,v?badge(v.storage,v.storage==='flash'?'':'neutral'):'—',h(size(k,v)),btn('Clear…','history-clear','quiet compact',`data-kind="${k}" data-title="${h(title)}" ${empty||!v?'disabled':''}`,'trash')];});
 return panel('Histories & stored data','Clear records kept by the access point',(state.histError?banner(h(state.histError),true):'')+table(['History','Kept in','Size',''],rows)+`<p class="mini-info panel-note">Temperature history and link events live in the firmware’s own database, which Orbit cannot edit safely, so they are not listed. Clearing cannot be undone.</p>`,'','full','trash');
}
// DNS ad blocking (Network & DNS -> Ad blocking): dnsmasq loads a blocklist
// kept in RAM; devices use it once the main router hands out this AP as DNS.
// [id, name, description, approximate rules]. Memory is about 175 bytes a rule
// on this unit (80,118 rules measured at 14 MB).
const AB_LISTS=[['oisd-small','OISD Small','Ads and trackers with the fewest false positives; the classic set-and-forget list.',64000],
 ['hagezi-light','HaGeZi Light','Ads, trackers and telemetry from popular sites. Very few false positives.',80000],
 ['stevenblack','StevenBlack Unified','Ads and malware hosts; a long-standing hosts list.',81000],
 ['hagezi-pro-mini','HaGeZi Pro mini','Stronger blocking of ads, trackers and telemetry; still conservative.',96000],
 ['hagezi-normal','HaGeZi Normal','Broad blocking; occasional breakage on some sites. Large lists slow down lookups that are not yet cached on this firmware’s DNS server.',180000],
 ['adguard-dns','AdGuard DNS filter','AdGuard’s list for DNS blocking, built from AdGuard Base, Tracking Protection, Mobile ads, EasyList and EasyPrivacy; its exceptions are honoured. About 35 MB of memory, and lookups not yet cached take about 0.2 s longer than with a ~100k list. Needs 80 MB free.',202000],
 ['oisd-big','OISD Big','Ads, trackers, malware and phishing, with few false positives. Measured on this unit: about 35 MB of memory, and lookups not yet cached take about 0.2 s longer than with a ~100k list. Needs 80 MB free.',212000]];
const AB_ADDONS=[['hostsvn','hostsVN','Vietnamese ads and trackers (18,000+ domains).',18600],['abpvn','ABPVN','Ad servers from the Vietnamese ABPVN filter list (its domain rules only).',80],['native-samsung','Samsung','Smart TV and phone telemetry.',200],['native-lgwebos','LG webOS','LG TV telemetry and ads.',600],['native-roku','Roku','Roku telemetry.',100],
 ['native-amazon','Amazon','Fire TV, Echo and Kindle telemetry. Can affect some Alexa features.',450],['native-apple','Apple','Apple telemetry. Can affect crash reports and some iCloud diagnostics.',130],
 ['native-winoffice','Windows & Office','Windows and Office telemetry.',500],['native-xiaomi','Xiaomi','Xiaomi phone and smart-home telemetry. Can affect some Mi Home features.',450],
 ['native-huawei','Huawei','Huawei telemetry.',230],['native-oppo-realme','OPPO & Realme','OPPO and Realme telemetry.',650],['native-vivo','vivo','vivo telemetry.',370],
 ['native-tiktok','TikTok','TikTok tracking. Blocks the app itself.',550],['peterlowe','Peter Lowe','A small, long-running ad-server list (mostly overlaps the main lists).',3600]];
const abEstimate=(list,addons)=>{const n=((AB_LISTS.find(x=>x[0]===list)||[])[3]||0)+addons.reduce((a,id)=>a+((AB_ADDONS.find(x=>x[0]===id)||[])[3]||0),0);return `About ${Math.round(n/1000)}k rules, roughly ${Math.max(1,Math.round(n*175/1e6))} MB of memory.`;};

const AB_INTERVALS=[['daily','Daily'],['weekly','Weekly'],['manual','Manual only']];
const AB_UPSTREAMS=[['google','Google (8.8.8.8)'],['cloudflare','Cloudflare (1.1.1.1)'],['quad9','Quad9 (9.9.9.9, blocks malware)']];
async function loadAdblock(){
 if(state.abLoading)return;state.abLoading=true;
 try{state.data.adblock=await backend('adblock_status',{},15000);state.abError='';}catch(error){state.abError=error.message;}
 finally{state.abTime=Date.now();state.abLoading=false;if(state.page==='network'&&state.tabs.network==='adblock')render();}
}
function adblockPanel(){
 const a=state.data.adblock,busy=a&&(a.state==='updating'||a.enabled&&!a.loaded&&a.state!=='failed');
 if(!state.abLoading&&(!a&&!state.abError||Date.now()-(state.abTime||0)>(busy?3000:30000)))setTimeout(loadAdblock,0);
 if(!a)return panel('DNS ad blocking','Block ads and trackers for the whole home',state.abError?banner(h(state.abError),true):'<div class="loading-state"><span class="spinner"></span>Reading ad-blocking status…</div>','','','shield');
 const ip=address(),listName=(AB_LISTS.find(x=>x[0]===a.list)||[])[1]||a.list;
 const [label,kind]=!a.enabled?['Off','neutral']:a.state==='failed'&&!a.loaded?['Failed','danger']:a.loaded&&a.state!=='updating'?['Blocking','']:['Loading…','warn'];
 const status=`<div class="detail-list">${detail('Status',badge(label,kind))}${detail('Blocklist',h(listName)+(arr(a.addons).length?` <small class="muted">+ ${h(arr(a.addons).map(id=>(AB_ADDONS.find(x=>x[0]===id)||[])[1]||id).join(', '))}</small>`:''))}${detail('Domains blocked',a.loaded&&a.domains?h(a.domains.toLocaleString()):'—')}${detail('Last updated',a.loaded&&a.updated?h(new Date(a.updated*1000).toLocaleString()):'—')}${a.enabled?detail('Next update',a.interval==='manual'?'When you press Update list now':a.next?h(new Date(a.next*1000).toLocaleString()):'After the list loads'):''}${detail('DNS memory',a.dnsmasq_kb?bytes(a.dnsmasq_kb*1024):'—')}${detail('Free memory',a.mem_available_kb?bytes(a.mem_available_kb*1024):'—')}</div>`;
 const form=`<form id="adblock-form"><div class="section-label">Blocklist</div><div class="choice-list">${AB_LISTS.map(([id,name,text,n])=>`<label class="choice"><input type="radio" name="list" value="${id}" ${a.list===id?'checked':''}><span><strong>${h(name)}</strong><small>${h(text)} About ${Math.round(n/1000)}k rules.</small></span></label>`).join('')}</div><div class="section-label">Add-ons</div><div class="addon-grid">${AB_ADDONS.map(([id,name,text])=>`<label class="addon" title="${h(text)}"><input type="checkbox" name="addon" value="${id}" ${arr(a.addons).includes(id)?'checked':''}><span><strong>${h(name)}</strong><small>${h(text)}</small></span></label>`).join('')}</div><p class="mini-info" id="ab-estimate">${h(abEstimate(a.list,arr(a.addons)))} The real count appears after the list loads.</p><div class="form-grid"><label class="field">Upstream DNS<select name="upstream">${AB_UPSTREAMS.map(([id,n])=>`<option value="${id}" ${a.upstream===id?'selected':''}>${h(n)}</option>`).join('')}</select><span class="field-hint">Where the access point sends allowed lookups. It no longer follows ${routerMode()?'your provider’s':'the main router’s'} DNS while blocking is on.</span></label><label class="field">Automatic updates<select name="interval">${AB_INTERVALS.map(([id,n])=>`<option value="${id}" ${(a.interval||'daily')===id?'selected':''}>${h(n)}</option>`).join('')}</select><span class="field-hint">Lists change daily. After a restart the list is downloaded again whatever you choose, because it is kept in memory.</span></label></div><div class="modal-actions start">${a.enabled?`<button class="button primary" type="submit">${icon('check')}<span>Save</span></button>${btn('Update list now','adblock-update','quiet compact','','refresh')}${btn('Turn off','adblock-off','danger compact','','x')}`:`<button class="button primary" type="submit">${icon('shield')}<span>Turn on ad blocking</span></button>`}</div></form>`;
 const main=panel('DNS ad blocking','Block ads, trackers and telemetry for every device that uses this access point for DNS',status+form+(a.state==='failed'?banner('The last update failed. Ad blocking keeps the previous list if one was loaded; check the Internet connection and try again.',true):''),badge(label,kind),'','shield');
 const allow=panel('Allowed domains','Unblock a site that a list breaks; its subdomains are allowed too',`<form id="adblock-allow-form" class="form-inline"><input name="domain" aria-label="Domain to allow" required placeholder="example.com" maxlength="253"><button class="button" type="submit">${icon('plus')}<span>Allow</span></button></form>${arr(a.allow).length?table(['Domain',''],arr(a.allow).map(d=>[`<span class="mono">${h(d)}</span>`,btn('Remove','adblock-unallow','quiet compact',`data-domain="${h(d)}"`,'trash')])):'<p class="mini-info">No domains allowed yet.</p>'}<div class="section-label">Check a domain</div><form id="adblock-test-form" class="form-inline"><input name="domain" aria-label="Domain to check" required placeholder="ads.example.com" maxlength="253"><button class="button" type="submit">${icon('search')}<span>Check</span></button></form>${state.abTest?`<div class="advice ${state.abTest.blocked?'':'good'}">${icon(state.abTest.blocked?'lock':'check')}<span>${h(state.abTest.domain)}: ${state.abTest.blocked?`blocked (listed as ${h(state.abTest.listed)})`:state.abTest.allowed?`allowed by your rule for ${h(state.abTest.allowed)}`:state.abTest.listed?'listed, but blocking is not loaded':'not blocked'}</span></div>`:''}`,'','','check');
 // In router mode this unit hands out addresses itself, and its DHCP server
 // already gives devices this address as DNS; only bridge mode needs the
 // main router changed.
 const bridgeHowto=()=>panel('Use it for your whole home','One change on your main router',`<ol class="steps"><li>In your main router’s LAN or DHCP settings, set the <strong>DNS server</strong> handed to devices to <span class="mono">${h(ip)}</span>.</li><li>Reserve <span class="mono">${h(ip)}</span> for this access point in the router’s DHCP reservations, so its address never changes.</li><li>If the router also hands out IPv6 DNS servers, turn that off or point it here too; otherwise devices can bypass blocking over IPv6.</li><li>Reconnect a device (or wait for its lease to renew), then use <em>Check a domain</em> or open a site with ads.</li></ol><p class="mini-info">Individual devices on your home network can also use <span class="mono">${h(ip)}</span> as their DNS server directly. Encrypted DNS in browsers (DNS over HTTPS) bypasses any DNS blocker.</p>`,'','','info');
 const howto=routerMode()?panel('Use it for your whole home','Nothing to change on another router',`<p class="mini-info first">This access point is running as your router (${h(state.data.opmode?.mode||'router')} mode), so devices that get their address from it already use <span class="mono">${h(ip)}</span> for DNS. Turn blocking on and reconnect a device, or wait for its lease to renew.</p><p class="mini-info">Devices with a manually set DNS server, and browsers using encrypted DNS (DNS over HTTPS), bypass any DNS blocker.</p>`,'','','info'):bridgeHowto();
 return `<div class="two-col">${main}${allow}</div>`+adblockStatsPanel(a)+howto;
}
async function loadAdblockStats(){
 if(state.abStatsLoading)return;state.abStatsLoading=true;
 try{state.data.abStats=await backend('adblock_stats',{},15000);}catch{}
 finally{state.abStatsTime=Date.now();state.abStatsLoading=false;if(state.page==='network'&&state.tabs.network==='adblock'&&!$('#page').contains(document.activeElement))render();}
}
function adblockStatsPanel(a){
 if(!a.enabled)return '';
 const st=state.data.abStats;
 if(!state.abStatsLoading&&Date.now()-(state.abStatsTime||0)>30000)setTimeout(loadAdblockStats,0);
 const toggle=`<label class="toggle" title="Collect statistics"><input type="checkbox" id="ab-stats-toggle" aria-label="Collect statistics" ${st?.collecting!==false?'checked':''}><span class="toggle-track"></span></label>`;
 if(!st)return panel('Is it working?','Queries answered by this access point','<div class="loading-state"><span class="spinner"></span>Reading statistics…</div>',toggle,'','activity');
 if(!st.collecting)return panel('Is it working?','Statistics are off',`<p class="mini-info first">Turn statistics on to see how many lookups devices send here and how many are blocked.</p>`,toggle,'','activity');
 const q=st.queries||0,b=st.blocked||0,pct=q?(b*100/q):0,clients=[...arr(st.clients)].sort((x,y)=>(y[1]||0)-(x[1]||0)),domains=[...arr(st.domains)].sort((x,y)=>(y[1]||0)-(x[1]||0)||String(x[0]).localeCompare(y[0]));
 const now=Math.floor(Date.now()/3600000)*3600,hours=new Map(arr(st.hours).map(x=>[x[0],x]));
 const slots=Array.from({length:24},(_,i)=>now-(23-i)*3600),series=[{name:'Queries',values:slots.map(t=>hours.get(t)?.[1]??0)},{name:'Blocked',values:slots.map(t=>hours.get(t)?.[2]??0)}];
 const age=st.since?Math.max(0,Date.now()/1000-st.since):0;
 const verdict=q===0?banner(age>300?'No device has used this access point for DNS yet. Check that your main router hands out <span class="mono">'+h(address())+'</span> as the DNS server, then reconnect a device.':'Collecting… the first numbers appear about a minute after devices start using this DNS.',age>300)
  :b===0&&q>200?banner('Devices are using this DNS, but nothing has been blocked yet. Check a known ad domain with <em>Check a domain</em>.',true)
  :`<div class="advice good">${icon('check')}<span>Working: ${clients.length} device${clients.length===1?'':'s'} use this DNS, and ${pct.toFixed(1)}% of lookups were blocked.</span></div>`;
 const cards=`<div class="mini-stats"><div><small>Lookups</small><strong>${h(q.toLocaleString())}</strong></div><div><small>Blocked</small><strong>${h(b.toLocaleString())}</strong></div><div><small>Blocked share</small><strong>${pct.toFixed(1)}%</strong></div><div><small>Devices</small><strong>${clients.length}</strong></div></div>`;
 const chart=svgChart(series,{height:120,format:v=>Math.round(v).toLocaleString()})+`<div class="legend-meta"><span>Last 24 hours, per hour</span><span>${st.updated?`Updated ${h(new Date(st.updated*1000).toLocaleTimeString())}`:''}</span></div>`;
 const top=table(['Blocked domain','Times',''],domains.map(([d,n])=>[`<span class="mono">${h(d)}</span>`,h(n),btn('Allow','adblock-allow-domain','quiet compact',`data-domain="${h(d)}"`,'check')]),'Nothing blocked yet.');
 const devs=table(['Device','Lookups','Blocked'],clients.map(([ip,cq,cb])=>[`${h(deviceLabel(ip)||'Device')}<small class="mono">${h(ip)}</small>`,h(cq),`${h(cb)}<small>${cq?(cb*100/cq).toFixed(1):'0'}%</small>`]),'No devices yet.');
 return panel('Is it working?',`Lookups answered by this access point${st.since?` since ${h(new Date(st.since*1000).toLocaleString())}`:''}`,
  verdict+cards+chart+`<div class="tabs stats-tabs" role="tablist">${[['domains','Blocked domains',domains.length],['devices','Devices',clients.length]].map(([id,title,n])=>`<button type="button" class="tab ${id===(state.abStatsTab||'domains')?'active':''}" role="tab" aria-selected="${id===(state.abStatsTab||'domains')}" data-action="ab-stats-tab" data-tab="${id}"><span>${title}</span><span class="tab-count">${n}</span></button>`).join('')}</div>${(state.abStatsTab||'domains')==='devices'?devs:top}<div class="modal-actions start">${btn('Reset statistics','adblock-stats-reset','quiet compact','','trash')}</div><p class="mini-info">Only counts are kept, in memory, and they start again after a restart. Orbit keeps no list of the sites each device visits. Lookups the access point makes for itself are not counted.</p>`,
  toggle,'','activity');
}
// Wake-on-LAN (Clients -> Wake). Every device the access point knows of:
// connected Wi-Fi and wired clients, the neighbour (ARP) table, which keeps
// sleeping computers for a while, and devices the owner has named.
function wakeDevices(){
 const own=new Set(['bridge','eth0','eth1'].map(k=>normMac(state.data[k]?.macaddr)).filter(Boolean)),gw=gatewayIP();
 const map=new Map();
 const add=(mac,src,ip,name)=>{
  mac=normMac(mac);if(!/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(mac)||mac==='00:00:00:00:00:00'||parseInt(mac.slice(0,2),16)%2||own.has(mac))return;
  const d=map.get(mac)||{mac,ip:'',name:'',src:new Set()};
  d.src.add(src);if(ip&&!d.ip)d.ip=ip;if(name&&!d.name)d.name=name;map.set(mac,d);
 };
 for(const c of clients())add(c.mac,'Wi-Fi',c.ip,c.named?c.name:c.name!=='Wireless device'?c.name:'');
 for(const d of wiredDevices())if(!d.ip||d.ip!==gw)add(d.mac,'Wired',d.ip,d.hostname);
 for(const n of list(state.data.neighbors?.entries))if(n.ipaddr!==gw&&!/^(fe80|ff)/i.test(n.ipaddr||''))add(n.macaddr,'Recently seen',n.ipaddr);
 for(const mac of Object.keys(state.names||{}))add(mac,'Saved');
 // Locally administered (randomised) MACs are usually phones using private addresses.
 const priv=mac=>(parseInt(mac.slice(0,2),16)&2)===2;
 const rank=d=>d.src.has('Saved')?0:priv(d.mac)?4:d.src.has('Wired')?1:d.src.has('Recently seen')&&!d.src.has('Wi-Fi')?2:3;
 return [...map.values()].map(d=>({...d,name:state.names[d.mac]||d.name,private:priv(d.mac)})).sort((a,b)=>rank(a)-rank(b)||(a.name||'~').localeCompare(b.name||'~')||a.mac.localeCompare(b.mac));
}
function wakePanel(){
 const filter=state.search.toLowerCase();
 const devices=wakeDevices().filter(d=>`${d.name} ${d.ip} ${d.mac}`.toLowerCase().includes(filter));
 const rows=devices.map(d=>{
  const online=d.src.has('Wi-Fi')||d.src.has('Wired');
  const tags=[...d.src].filter(x=>x!=='Recently seen'||!online).map(x=>badge(x,x==='Saved'?'':'neutral')).join(' ')+(d.mac===selfMac()?` ${badge('This device')}`:'')+(d.private?` <span title="A randomised address, usually a phone or tablet. These cannot normally be woken.">${badge('Private MAC','neutral')}</span>`:'');
  return [`<div class="client-name"><span class="client-icon">${icon(d.src.has('Wi-Fi')?'wifi':d.src.has('Wired')?'ethernet':'devices')}</span><div>${h(d.name||(d.ip?`Device at ${d.ip}`:'Unnamed device'))}<small class="mono">${h(d.mac)}${d.ip?` · ${h(d.ip)}`:''}</small></div></div>`,tags,
   `<div class="rules-actions">${btn('Wake','wake','compact',`data-mac="${h(d.mac)}"`,'power')}${btn(state.names[d.mac]?'Rename':'Save','rename','quiet compact',`data-mac="${h(d.mac)}"`,'file')}</div>`];
 });
 return panel('Wake on LAN','Send a magic packet to a sleeping computer',`<div class="section-label">Devices this access point knows</div>${table(['Device','Seen as',''],rows,filter?'No device matches the search.':'No devices are known yet.')}<div class="section-label">Another device</div><form id="wake-form" class="form-inline"><input name="mac" aria-label="MAC address" required placeholder="MAC address, e.g. 3c:7c:3f:12:34:56" maxlength="17" pattern="([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}"><button class="button primary" type="submit">${icon('power')}<span>Wake</span></button></form><p class="mini-info">A sleeping computer drops off the Wi-Fi and wired lists, and later out of the recently-seen list. Press <strong>Save</strong> while it is still listed to keep it here. The computer must have Wake-on-LAN turned on in its firmware and operating system, and is usually woken over Ethernet. Orbit sends the packet from the access point to UDP port 9.</p>`,'','','power');
}
function addCreate(row){draft.set(row.config,row.section,row.option,row.oldValue,row.newValue,row.label);}
// Stock values of the extra SSIDs on this firmware, restored when the
// isolated guest network is removed.
const STOCK_GUEST={network:'lan',isolate:undefined,wsplcd_unmanaged:undefined,repacd_security_unmanaged:undefined,SteeringDisabled:'0',map:'3',MapBSSType:'32',mapVlanID:undefined,map8021qvlan:'10',wps_pbc:undefined,wps_pbc_enable:undefined,disabled:'1'};
function removeGuest(){
 if(state.pending)throw new Error('Finish the confirmation window first.');
 const snapshot=new Map(draft.changes);
 try{
  const sections=[['network','orbitguest'],['dhcp','orbitguest'],...entries('firewall').filter(([id])=>/^orbitguest(_|$)/.test(id)).map(([id])=>['firewall',id])];
  for(const [c,s] of sections)if(cfg(c,s)['.type'])draft.set(c,s,'.delete',meaningful(cfg(c,s)),undefined,`Remove ${c} ${s}`);
  const lanZone=entries('firewall').find(([,r])=>r['.type']==='zone'&&list(r.network).includes('lan'));
  if(lanZone){const [id,z]=lanZone,src=list(z.masq_src);
   if(src.includes('192.168.50.0/24')){const rest=src.filter(x=>x!=='192.168.50.0/24');
    if(rest.length)setChange('firewall',id,'masq_src',rest,'Uplink NAT without the guest subnet');
    else{setChange('firewall',id,'masq_src',undefined,'Remove guest-only NAT list');setChange('firewall',id,'masq',undefined,'Remove NAT added for guests');}}}
  for(const section of guest){
   if(cfg('wireless',section).network!=='orbitguest')continue;
   for(const [o,v] of Object.entries(STOCK_GUEST))setChange('wireless',section,o,v,`${section===guest[0]?'2.4':'5'} GHz extra SSID · back to main LAN (${o})`);
   syncGuest(section);
  }
 }catch(error){draft.changes=snapshot;updateDraftBar();throw error;}
 updateDraftBar();render();toast('Guest network removal added to the draft. Review and apply it.');
}
function prepareGuest(){
 const snapshot=new Map(draft.changes);
 try{prepareGuestRows();}catch(error){draft.changes=snapshot;updateDraftBar();throw error;}
}
function prepareGuestRows(){
 const zones=entries('firewall').filter(([,r])=>r['.type']==='zone'&&list(r.network).includes('lan'));
 if(zones.length!==1)throw new Error('The LAN firewall zone is ambiguous; the automatic guest setup is unavailable.');
 const [zoneId,zone]=zones[0],lanIP=lan()['ipv4-address']?.[0];if(!lanIP)throw new Error('The current LAN subnet is unavailable.');
 if(!state.config.repacd)throw new Error('Sign in again to load the vendor mesh configuration first.');
 const rows=guestPlan({lanZone:zone.name,lanAddress:lanIP.address,lanMask:lanIP.mask});
 if(rows.some(row=>cfg(row.config,row.section)['.type']))throw new Error('A guest setup already exists. Refresh before editing it.');
 if(zone.masq_src?.length)throw new Error('A custom LAN NAT policy exists. Review it before using the automatic guest setup.');
 rows.forEach(addCreate);
 if(zone.masq!=='1'){
  setChange('firewall',zoneId,'masq','1','Guest uplink NAT');setChange('firewall',zoneId,'masq_src',['192.168.50.0/24'],'Limit NAT to guest subnet');
 }else if(zone.masq_src?.length&&!zone.masq_src.includes('192.168.50.0/24'))setChange('firewall',zoneId,'masq_src',[...list(zone.masq_src),'192.168.50.0/24'],'Include guest subnet in uplink NAT');
 for(const section of guest){
  for(const [option,value] of Object.entries(localGuestSettings))setChange('wireless',section,option,value,`Local guest · ${section===guest[0]?'2.4':'5'} GHz ${option}`);
  syncGuest(section);
 }
 toast('Guest bridge and firewall policy added to the review draft. Set passwords and enable its SSIDs before applying.');render();
}

const slowActions=new Set(['adblock-allow-domain','adblock-stats-reset','adblock-update','adblock-off','adblock-unallow','history-clear','iperf-start','iperf-stop','wake','ts-check','ts-install','ts-run','ts-login','ts-logout','ts-share','ts-autostart','upgrade','restore','speedtest','support-bundle','capture-download','scan','rename','block']);
document.addEventListener('click',event=>{
 const b=event.target.closest('.th-sort');if(!b)return;
 const key=b.dataset.sortKey,col=Number(b.dataset.col),cur=sorts[key];
 if(!cur||cur.col!==col)sorts[key]={col,dir:1};else if(cur.dir===1)sorts[key]={col,dir:-1};else delete sorts[key];
 localStorage.setItem('orbit_sorts',JSON.stringify(sorts));render();
 document.querySelector(`.th-sort[data-sort-key="${CSS.escape(key)}"][data-col="${col}"]`)?.focus();
});
$('#page').addEventListener('input',event=>{
 const el=event.target;if(!el.classList?.contains('table-search'))return;
 const key=el.dataset.filterKey,f=el.value.trim().toLowerCase();filters[key]=el.value.trim();
 const t=document.querySelector(`table[data-table-key="${CSS.escape(key)}"]`);if(!t)return;
 let n=0,total=0;for(const tr of t.tBodies[0].rows){if(tr.cells.length===1&&tr.cells[0].colSpan>1)continue;total++;const ok=!f||tr.textContent.toLowerCase().includes(f);tr.hidden=!ok;if(ok)n++;}
 const c=document.querySelector(`[data-count-key="${CSS.escape(key)}"]`);if(c)c.textContent=f?`${n} of ${total}`:'';
});
document.addEventListener('click',async event=>{
 const el=event.target.closest('[data-action]');if(!el)return;const action=el.dataset.action;
 if(slowActions.has(action)){if(el.dataset.busy)return;el.dataset.busy='1';}
 try{
  if(action==='reconnect'&&state.pending?.reconnect){location.href=`${location.protocol}//${state.pending.reconnect}${location.port?':'+location.port:''}/owner/#recover=${encodeURIComponent(JSON.stringify(state.pending))}`;}
  else if(action==='wifi-tab'){state.wifiTab=el.dataset.tab;render();enter();}
  else if(action==='conn-refresh')await loadConnections();
  else if(action==='history-clear'){const kind=el.dataset.kind;await confirmAction(`Clear ${el.dataset.title.toLowerCase()}?`,kind==='restarts'?'The stability summary starts again from the next restart. A copy of the current list is kept on the access point.':'This cannot be undone.',async()=>{state.data.histories=await backend('history_clear',{kind},40000);state.histTime=Date.now();if(kind==='iperf'&&state.data.iperf)state.data.iperf.results=[];if(['restarts','firmware','speedtest'].includes(kind))await refresh(true);render();toast('Cleared.');});}
  else if(action==='ab-stats-tab'){state.abStatsTab=el.dataset.tab;render();}
  else if(action==='adblock-allow-domain'){state.data.adblock=await backend('adblock_allow',{domain:el.dataset.domain},20000);state.abTime=Date.now();render();toast(`${el.dataset.domain} allowed. The blocklist reloads in a few seconds.`);}
  else if(action==='adblock-stats-reset')await confirmAction('Reset ad-blocking statistics?','Counts start again from zero. Blocking is not affected.',async()=>{state.data.abStats=await backend('adblock_stats_reset',{},20000);state.abStatsTime=Date.now();render();toast('Statistics reset.');});
  else if(action==='adblock-update'){state.data.adblock=await backend('adblock_update',{},20000);state.abTime=Date.now();render();toast('Updating the blocklist…');}
  else if(action==='adblock-off'){const a=state.data.adblock||{};await confirmAction('Turn off ad blocking?','dnsmasq restarts without the blocklist; devices that use this access point for DNS see ads again.',async()=>{state.data.adblock=await backend('adblock_set',{enabled:false,list:a.list||'hagezi-light',upstream:a.upstream||'google',interval:a.interval||'daily',addons:arr(a.addons)},30000);state.abTime=Date.now();render();toast('Ad blocking is off.');});}
  else if(action==='adblock-unallow'){state.data.adblock=await backend('adblock_allow',{domain:el.dataset.domain,remove:true},20000);state.abTime=Date.now();render();toast('Removed. The blocklist reloads in a few seconds.');}
  else if(action==='iperf-start'){state.data.iperf=await backend('iperf_start',{minutes:Number(el.dataset.minutes)},20000);state.iperfTime=Date.now();render();toast('Speed test server is listening.');}
  else if(action==='iperf-stop'){state.data.iperf=await backend('iperf_stop',{},15000);state.iperfTime=Date.now();render();toast('Speed test server stopped.');}
  else if(action==='copy-text'){const t=el.dataset.text;try{await navigator.clipboard.writeText(t);toast('Copied.');}catch{prompt('Copy this command:',t);}}
  else if(action==='wake'){const r=await backend('wake',{mac:el.dataset.mac},20000);toast(`Magic packet sent to ${r.mac}.`);}
  else if(action==='ts-check'){const r=await backend('tailscale_check',{},40000);toast(`Latest Tailscale release: ${r.version}.`);await loadTailscale();}
  else if(action==='ts-install'){await confirmAction('Download Tailscale?',`About 37 MB is downloaded from pkgs.tailscale.com, checked against its published checksum and unpacked into memory (about 70 MB). ${state.data.tsStatus?.daemon?'Tailscale restarts once the new version is verified.':''}`,async()=>{await backend('tailscale_install',{},20000);toast('Download started.');await loadTailscale();});}
  else if(action==='ts-run'){const on=el.dataset.on==='1';await backend('tailscale_run',{on},30000);toast(on?'Tailscale is starting.':'Tailscale stopped and removed from memory.');await loadTailscale();}
  else if(action==='ts-login'){const w=window.open('about:blank','_blank');try{const t=state.data.tsStatus||{},r=await backend('tailscale_login',{share:arr(t.routes).includes(t.lan)},40000);if(r.auth_url){if(w)w.location.href=r.auth_url;else location.href=r.auth_url;toast('Finish signing in on the Tailscale page.');}else{w?.close();toast('Tailscale is connected.');}}catch(error){w?.close();throw error;}await loadTailscale();}
  else if(action==='ts-logout')await confirmAction('Sign out of Tailscale?','This access point leaves your tailnet until you sign in again. If you are connected through Tailscale right now, you will lose this page.',async()=>{await backend('tailscale_logout',{},20000);await loadTailscale();});
  else if(action==='ts-share'){const on=el.dataset.on==='1';await backend('tailscale_share',{on},20000);toast(on?'Home network advertised. Approve the route in the Tailscale admin console.':'Home network no longer advertised.');await loadTailscale();}
  else if(action==='ts-fw-on'||action==='ts-fw-off')stageTsFirewall(action==='ts-fw-on');
  else if(action==='rec-review')$('#review-button').click();
  else if(action==='rec-enable'||action==='rec-disable'){if(state.pending){toast('Finish the confirmation window first.',true);return;}stageRecording(action==='rec-enable');updateDraftBar();render();toast(action==='rec-enable'?'Recording staged. Review and apply to start.':'Stopping the recorder is staged. Review and apply.');}
  else if(action==='page-tab'){state.tabs[el.dataset.page]=el.dataset.tab;sessionStorage.setItem('orbit_tabs',JSON.stringify(state.tabs));render();enter();}
  else if(action==='review-cancel')$('#review-dialog').close();
  else if(action==='guest-plan')prepareGuest();
  else if(action==='guest-remove')removeGuest();
  else if(action==='last-revert')stageLastRevert();
  else if(action==='last-dismiss'){localStorage.removeItem('orbit_last_applied');render();}
  else if(action==='scan')await runScan(Number(el.dataset.band));
  else if(action==='rf-toggle'||action==='rf-delete'){
   rfGuard();const kind=el.dataset.kind,row=rfRows(kind).find(r=>String(r._idx??'')===el.dataset.idx);if(!row||!RF[kind])throw new Error('Rule not found. Refresh and try again.');
   const remove=action==='rf-delete',change=remove?{...row,_method:'del'}:{...row,enabled:flip(row.enabled),_method:'update'};
   await rfConfirm(remove?'Remove this rule?':'Change this rule?',remove?'The rule is deleted.':`The rule is turned ${truthy(row.enabled)?'off':'on'}.`,()=>rfSaveList(kind,[change]));
  }
  else if(action==='block'){if(state.pending)throw new Error('Finish the confirmation window first.');const mac=el.dataset.mac;await confirmAction(`Block ${nameOf(mac)||mac}?`,'The device is added to the block list of every client Wi-Fi network in your review draft. Nothing changes until you review and apply; the 90-second rollback still protects the change.',async()=>{setBlocked(mac,true);render();toast('Block added to your review draft.');});}
  else if(action==='unblock'){if(state.pending)throw new Error('Finish the confirmation window first.');setBlocked(el.dataset.mac,false);render();toast('Unblock added to your review draft.');}
  else if(action==='rename'){const mac=normMac(el.dataset.mac);await confirmAction('Name this device',`${mac}. Leave the name empty to remove it. Names are saved on the access point.`,async value=>{const r=await backend('names_set',{mac,name:value.trim()});state.names=r.names&&!Array.isArray(r.names)?r.names:{};render();toast(value.trim()?'Device name saved.':'Device name removed.');},{prompt:{value:nameOf(mac),placeholder:'Device name',maxlength:32}});}
  else if(action==='reveal-key'){const id=el.dataset.section;state.revealed.has(id)?state.revealed.delete(id):state.revealed.add(id);render();}
  else if(action==='copy-key'){await copyText(String(cfg('wireless',el.dataset.section).key||''));toast('Wi-Fi password copied.');}
  else if(action==='capture-stop'){state.data.captureStatus=await backend('capture_stop');render();}
  else if(action==='capture-download'){await downloadBackend('capture_download');state.data.captureStatus={running:false,size:0,available:false};render();toast('Capture downloaded and deleted from the access point.');}
  else if(action==='support-bundle'){toast('Collecting logs and status… this takes a few seconds.');await downloadBackend('support_bundle');toast('Support bundle downloaded. Passwords and keys are redacted.');}
  else if(action==='route-delete'){const v6=el.dataset.v6==='1',rows=list(state.data[v6?'routes6cfg':'routes4cfg']?.data),row=rows.find(r=>String(r.index)===el.dataset.index);if(!row)throw new Error('Route not found. Refresh and try again.');await confirmAction('Remove this static route?',`${row.Network} ${v6?'/'+row.Prefix:row.Netmask} via ${row.Gateway}. It is removed immediately.`,()=>saveRoutes(v6,rows.filter(r=>r!==row)));}
  else if(action==='restore'){
   const file=$('#restore-file')?.files?.[0];if(!file)throw new Error('Choose a backup archive first.');if(state.pending||draft.list().length)throw new Error('Finish or discard pending settings first.');
   toast('Uploading backup…');const up=await uploadFile(file,'/tmp/backup.tar.gz');
   await confirmAction('Restore this backup?',`${file.name} · ${bytes(up.size)}. The saved configuration is replaced and the access point restarts. A backup from before the ISP lockdown switches FPT management back on.`,async()=>{await api('oui.system','backup_restore',{},300000);await api('system','reboot').catch(()=>{});markConnection('Restarting…',false);toast('Backup restored. The access point is restarting.');},{onCancel:()=>api('oui.system','backup_clean',{},60000)});
  }
  else if(action==='upgrade'){
   const file=$('#firmware-file')?.files?.[0],keep=$('#firmware-keep')?.checked!==false;if(!file)throw new Error('Choose a firmware image first.');
   if(state.pending||draft.list().length)throw new Error('Finish or discard pending settings first.');
   toast('Uploading and checking the image…');const up=await uploadFile(file,'/tmp/firmware.bin');
   const test=await api('rpc-sys','upgrade_test',{},300000);
   if(test.code!==0){await api('rpc-sys','upgrade_clean',{},60000).catch(()=>{});const why=String(test.stderr||'').split('\n').map(x=>x.trim()).filter(Boolean),line=why.find(x=>/NOT .*signed|invalid|mismatch|missing|fail/i.test(x))||why[0];throw new Error(`The firmware rejected this image${line?`: ${line.slice(0,160)}`:''}.`);}
   await confirmAction('Install this firmware?',`${file.name} · ${bytes(up.size)} · MD5 ${up.checksum||'—'}. The access point restarts and stays offline for several minutes; do not unplug it. ${keep?'Settings are kept. An FPT image can switch ISP services back on, so check Administration → ISP access afterwards.':'Settings are NOT kept: Orbit, your Wi-Fi settings and the ISP lockdown are erased.'}`,async()=>{await api('rpc-sys','upgrade_start',{keep},30000);markConnection('Installing firmware…',false);toast('Firmware installation started. Reconnect in a few minutes.');},{typed:keep?null:'ERASE',onCancel:()=>api('rpc-sys','upgrade_clean',{},60000)});
  }
  else if(action==='factory-reset')await confirmAction('Reset to factory settings?','Every setting is erased: Wi-Fi names and passwords, Orbit, and the ISP lockdown. FPT remote management and automatic updates switch back on. The access point restarts.',async()=>{if(state.pending)throw new Error('Finish the confirmation window first.');await api('rpc-sys','factory',{},300000);markConnection('Resetting…',false);toast('Factory reset started.');},{typed:'RESET'});
  else if(action==='use-channel'){setChange('wireless','wifi0','channel',el.dataset.channel,'2.4 GHz channel');updateDraftBar();toast(`Channel ${el.dataset.channel} added to your draft. Review to apply it.`);}
  else if(action==='speedtest')await confirmAction('Run a speed test?','The access point downloads and uploads test data for about 30 seconds. Network traffic can slow down while it runs, and the mesh daemon pauses briefly.',runSpeedtest);
  else if(action==='isp-toggle'){
   const enable=el.checked,title=el.dataset.title,service=el.dataset.service;el.checked=!enable;
   await confirmAction(enable?`Turn on ${title}?`:`Turn off ${title}?`,enable?'This gives your provider that remote access path again. It starts now and also after every restart until you turn it off here.':'The service stops now and stays off after a restart.',async()=>{if(state.pending||draft.list().length)throw new Error('Finish or discard pending settings first.');await backend('isp_service',{service,enabled:enable},30000);await new Promise(r=>setTimeout(r,1500));await refresh(true);toast(`${title} turned ${enable?'on':'off'}.`);});
  }
  else if(action==='apply'){
   $('#review-dialog').close();busy(true);
   try{await stageAndApply(api,draft.list(),{onPending:setPending,maintenance:async()=>{const s=await backend('status');return s.active||s.configuration_pending;}});toast('Applied temporarily. Reconnect if needed, then keep or undo the settings.');render();}
   catch(error){toast(`${error.message}${state.pending?' The recovery timer remains active.':''}`,true);}
   finally{busy(false);}
  }else if(action==='confirm'||action==='rollback'){
   if(!state.pending||state.pending.kind!=='settings')return;
   await rpc(state.pending.sid,'uci',action==='confirm'?'confirm':'rollback');if(action==='confirm')rememberApplied(draft.list());if(action==='rollback')for(const config of state.pending.configs||[])await rpc(state.pending.sid,'uci','revert',{config});clearPending();draft.clear();await refresh(true);toast(action==='confirm'?'Changes retained.':'Previous configuration restored.');
  }else if(action==='rule-toggle'){
   const r=cfg('firewall',el.dataset.section);if(!String(r.name).startsWith('Orbit:'))throw new Error('This rule is protected.');setChange('firewall',el.dataset.section,'enabled',r.enabled==='0'?'1':'0',`${r.name} · enabled`);updateDraftBar();toast('Rule change added to draft.');
  }else if(action==='rule-delete'){
   const r=cfg('firewall',el.dataset.section);if(!String(r.name).startsWith('Orbit:'))throw new Error('This rule is protected.');draft.set('firewall',el.dataset.section,'.delete',meaningful(r),undefined,`Remove ${r.name}`);updateDraftBar();toast('Rule removal added to draft.');
  }else if(action==='log-tab'){state.logTab=el.dataset.tab;state.log='';render();await loadLog();}
  else if(action==='log-refresh')await loadLog();
  else if(action==='log-download')download(`orbit-${state.logTab}.txt`,state.log);
  else if(action==='backup'){
   const response=await fetch('/cgi-bin/cgi-backup',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({sessionid:state.sid}),signal:AbortSignal.timeout(30000)});
   const data=await response.arrayBuffer(),magic=new Uint8Array(data);if(!response.ok||magic[0]!==31||magic[1]!==139)throw new Error('The router did not return a configuration archive.');download(`orbit-backup-${new Date().toISOString().slice(0,10)}.tar.gz`,data,'application/gzip');toast('Private backup downloaded.');
  }else if(action==='reboot')await confirmAction('Restart your access point?','All connected devices will disconnect for a few minutes. Finish any settings confirmation window before restarting.',async()=>{const s=await backend('status');if(state.pending||s.active||s.configuration_pending)throw new Error('Finish the active rollback/SSH window before restarting.');await api('system','reboot');markConnection('Restarting…',false);toast('Restart requested. Reconnect when the AP returns.');});
  else if(action==='ssh-open')await confirmAction('Open a temporary SSH window?','Root SSH will be allowed only from this browser’s IPv4 address. It closes after 80 seconds; the temporary firewall and SSH settings roll back automatically.',async()=>{if(draft.list().length||state.pending)throw new Error('Finish or discard the current settings draft first.');const result=await backend('ssh_open',{},25000);state.data.maintenance=result;setPending({kind:'ssh',deadline:result.deadline});render();toast(`SSH open: ssh root@${address()}`);});
  else if(action==='ssh-close'){await backend('ssh_close');clearPending();state.data.maintenance={active:false};await refresh(true);toast('SSH stopped and temporary settings restored.');}
  else if(action==='service')await confirmAction(`${el.dataset.method} ${el.dataset.service}?`,'This changes the running service. DNS or mesh service actions can briefly interrupt connections; saved startup restrictions remain in effect.',async()=>{if(state.pending||draft.list().length)throw new Error('Finish or discard pending settings first.');await backend('service',{service:el.dataset.service,method:el.dataset.method},25000);await new Promise(r=>setTimeout(r,1200));await refresh(true);toast('Service action requested. Check its live state in the table.');});
  else if(action==='schedule-delete')await confirmAction('Remove this schedule?','The selected future action will no longer run.',async()=>{await backend('schedule_delete',{id:el.dataset.id});state.schedules=(await backend('schedule_list')).schedules;render();toast('Schedule removed.');});
 }catch(error){toast(error.message,true);}
 finally{delete el.dataset.busy;}
});
$('#page').addEventListener('change',event=>{
 const f=event.target.closest?.('#adblock-form');if(!f)return;
 const e=$('#ab-estimate');if(e)e.textContent=`${abEstimate(f.querySelector('input[name="list"]:checked')?.value,[...f.querySelectorAll('input[name="addon"]:checked')].map(x=>x.value))} The real count appears after the list loads.`;
});
$('#page').addEventListener('submit',async event=>{
 event.preventDefault();const form=event.target,data=Object.fromEntries(new FormData(form));
 try{
  if(form.id==='rule-form'){
   const values={...data,name:`Orbit: ${data.name.trim()}`,enabled:'1'};
   if(!data.name.trim())throw new Error('Give the rule a name.');
   if(data.dest===''&&['lan','orbitguest'].includes(data.src)&&data.target!=='ACCEPT')throw new Error('Blocking AP input from the local zones could lock out management or DNS. Use a forwarded destination for block rules.');
   if(data.dest===''&&data.src==='wan'&&data.target==='ACCEPT')throw new Error('Use the stock dashboard for deliberate WAN administration exposure.');
   if(data.dest_port&&!['tcp','udp','tcp udp'].includes(data.proto))throw new Error('Ports require TCP or UDP.');
   for(const key of ['src_ip','dest_ip'])if(data[key]&&data[key].split(/\s+/).some(x=>(x.includes(':')?'ipv6':'ipv4')!==data.family))throw new Error('Address family must match the rule.');
   const id=`orbit_${Date.now().toString(36)}`;
   for(const key of ['dest','src_ip','dest_ip','dest_port'])if(!values[key])delete values[key];
   const temp=new Draft();for(const [k,v] of Object.entries(values))temp.set('firewall',id,k,undefined,v,k);
   const error=temp.list().find(x=>x.error);if(error)throw new Error(error.error);
   draft.set('firewall',id,'.create',undefined,{type:'rule',values},values.name);form.reset();updateDraftBar();toast('Rule added to your review draft.');
  }else if(form.id==='adblock-form'){
   const a=state.data.adblock||{},list=data.list,upstream=data.upstream,interval=data.interval,addons=[...form.querySelectorAll('input[name="addon"]:checked')].map(x=>x.value);
   const go=async()=>{state.data.adblock=await backend('adblock_set',{enabled:true,list,upstream,interval,addons},30000);state.abTime=Date.now();render();toast(a.enabled?'Saved. The blocklist reloads in a few seconds.':'Ad blocking is starting: downloading the list.');};
   if(a.enabled)await go();else await confirmAction('Turn on ad blocking?','The access point downloads the list (2–4 MB) and restarts its DNS service, which takes a few seconds. Nothing changes for your devices until your main router hands out this access point as their DNS server.',go);
  }else if(form.id==='adblock-allow-form'){
   state.data.adblock=await backend('adblock_allow',{domain:data.domain},20000);state.abTime=Date.now();form.reset();render();toast('Allowed. The blocklist reloads in a few seconds.');
  }else if(form.id==='adblock-test-form'){
   state.abTest=await backend('adblock_test',{domain:data.domain},20000);render();
  }else if(form.id==='wake-form'){
   const mac=String(data.mac||'').trim().toLowerCase().replace(/-/g,':');
   if(!/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(mac))throw new Error('Enter a MAC address like 3c:7c:3f:12:34:56.');
   const r=await backend('wake',{mac},20000);toast(`Magic packet sent to ${r.mac}.`);
  }else if(form.id==='diagnostic-form'){
   state.diagOutput='';$('#diagnostic-output').hidden=false;$('#diagnostic-output').textContent=data.tool.startsWith('traceroute')?'Tracing the route… this takes up to 25 seconds.':'Running bounded network check…';
   const result=await backend('diagnostic',{tool:data.tool,host:data.host},40000);state.diagOutput=result.output||'No output.';if($('#diagnostic-output'))$('#diagnostic-output').textContent=state.diagOutput;
  }else if(form.id==='rf-portfwd-form'){
   rfGuard();const ports=v=>/^\d{1,5}(-\d{1,5})?$/.test(v)&&v.split('-').every(x=>Number(x)>=1&&Number(x)<=65535);
   if(!ports(data.src_dport.trim())||!/^\d{1,5}$/.test(data.dest_port.trim())||!ports(data.dest_port.trim()))throw new Error('Use ports from 1–65535; the external port can be a range such as 8000-8100.');
   if(!validIPv4(data.dest_ip.trim()))throw new Error('Enter the device’s IPv4 address.');
   const row={name:`${Date.now()}_${Math.floor(Math.random()*10000001)}`,enabled:true,proto:data.proto,src_dport:data.src_dport.trim(),dest_port:data.dest_port.trim(),dest_ip:data.dest_ip.trim(),_idx:'',_method:'add'};
   await rfConfirm('Add this port forward?',`${row.proto.toUpperCase()} ${row.src_dport} → ${row.dest_ip}:${row.dest_port}.`,async()=>{await rfSaveList('portfwd',[row]);form.reset();});
  }else if(form.id==='rf-parental-form'){
   rfGuard();const days=weekdays.filter(d=>data[d]);
   if(!/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(data.mac.trim()))throw new Error('Enter a MAC address such as aa:bb:cc:dd:ee:ff.');
   if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(data.start)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(data.stop))throw new Error('Use 24-hour times such as 22:00.');
   if(!days.length)throw new Error('Choose at least one day.');
   if(!data.name.trim()||/[\x00-\x1f<>]/.test(data.name))throw new Error('Give the rule a short name.');
   const row={name:data.name.trim(),enabled:true,mac:data.mac.trim().toLowerCase(),start:data.start,stop:data.stop,weekdays:days,_idx:'',_method:'add'};
   await rfConfirm('Add this parental control rule?',`${row.name}: ${row.mac} blocked ${row.start}–${row.stop} on ${days.join(', ')}.`,async()=>{await rfSaveList('parental',[row]);form.reset();});
  }else if(form.id==='rf-website-form'){
   rfGuard();const site=data.website.trim().toLowerCase(),ips=(data.ip||'ALL').trim().split(/[\s,]+/).filter(Boolean);
   if(!/^(?=.{1,253}$)([a-z0-9-]+\.)+[a-z]{2,}$/.test(site))throw new Error('Enter a website name such as example.com.');
   if(!(ips.length===1&&ips[0].toUpperCase()==='ALL')&&!ips.every(validIPv4))throw new Error('Use ALL, or device IPv4 addresses separated by spaces.');
   const row={website:site,ip:ips[0].toUpperCase()==='ALL'?['ALL']:ips,_method:'add'};
   await rfConfirm('Block this website?',`${site} for ${row.ip.join(', ')}.`,async()=>{await rfSaveList('website',[row]);form.reset();});
  }else if(form.id==='rf-dhcp-form'){
   rfGuard();if(!/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(data.mac.trim()))throw new Error('Enter a MAC address such as aa:bb:cc:dd:ee:ff.');
   if(!validIPv4(data.ip.trim()))throw new Error('Enter an IPv4 address.');
   const row={mac:data.mac.trim().toLowerCase(),ip:data.ip.trim(),_idx:'',_method:'add'};
   await rfConfirm('Add this reservation?',`${row.mac} always gets ${row.ip}.`,async()=>{await rfSaveList('dhcpres',[row]);form.reset();});
  }else if(form.id==='rf-dmz-form'){
   rfGuard();const on=!!data.enabled,ip=(data.dest_ip||'').trim();
   // The firmware rejects any DMZ change without a valid address, even turning it off.
   if(!validIPv4(ip))throw new Error(on?'Enter the DMZ device’s IPv4 address.':'Keep a valid IPv4 address in the field; the firmware needs one even to turn the DMZ off.');
   await rfConfirm(on?'Turn on the DMZ host?':'Turn off the DMZ host?',on?`Every unrequested connection from the internet goes to ${ip}.`:'The DMZ host is removed.',async()=>{const r=await api('data_repo.weboui','dmz_set',{dmz_v4:{...(state.data.dmz?.dmz_v4||{}),enabled:on,dest_ip:ip}},60000);if(r?.status===false)throw new Error('The firmware rejected the change.');state.data.dmz=await api('data_repo.weboui','dmz_get');render();});
  }else if(form.id==='rf-upnp-form'){
   rfGuard();const on=!!data.enabled;
   await rfConfirm(on?'Turn on UPnP?':'Turn off UPnP?',on?'Devices on your network can open ports on the WAN side without asking.':'Devices can no longer open ports themselves.',async()=>{const r=await api('data_repo.weboui','upnpd_set',{config:{enabled:on}},60000);if(r?.status===false)throw new Error('The firmware rejected the change.');state.data.upnpd=await api('data_repo.weboui','upnpd_get');render();});
  }else if(form.id==='rf-alg-form'){
   rfGuard();const values=Object.fromEntries(['ftp','tftp','sip','h323','pptp','rtsp','l2tp','ipsec'].map(k=>[k,data[k]?'1':'0']));
   await rfConfirm('Save the protocol helpers?',`On: ${Object.entries(values).filter(([,v])=>v==='1').map(([k])=>k.toUpperCase()).join(', ')||'none'}.`,async()=>{const r=await api('alg','set',values,60000);if(r?.status===false)throw new Error('The firmware rejected the change.');state.data.alg=await api('alg','get');render();});
  }else if(form.id==='block-form'){
   if(state.pending)throw new Error('Finish the confirmation window first.');setBlocked(data.mac.trim(),true);form.reset();render();toast('Block added to your review draft.');
  }else if(form.id==='capture-form'){
   state.data.captureStatus=await backend('capture_start',{iface:data.iface,packets:Number(data.packets),seconds:Number(data.seconds)},20000);render();toast('Capture started.');pollCapture();
  }else if(form.id==='speed-schedule-form'){
   if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(data.schedule))throw new Error('Use a 24-hour time such as 03:00.');
   const payload={auto:!!data.auto,schedule:data.schedule,...Object.fromEntries(weekdays.map(d=>[d,!!data[d]]))};
   if(payload.auto&&!weekdays.some(d=>payload[d]))throw new Error('Choose at least one day.');
   const r=await api('data_repo.weboui','speedtest_set',payload,30000);if(r?.status===false)throw new Error('The firmware rejected the schedule.');
   state.data.speedCfg=await api('data_repo.weboui','speedtest_get');render();toast(payload.auto?`Speed test scheduled at ${payload.schedule}.`:'Scheduled speed test turned off.');
  }else if(form.classList.contains('route-form')){
   const v6=form.dataset.v6==='1',net=data.network.trim(),mask=data.mask.trim(),gw=data.gateway.trim();
   if(v6){if(!validIP(net)||!net.includes(':')||!/^\d+$/.test(mask)||Number(mask)<1||Number(mask)>128||!validIP(gw)||!gw.includes(':'))throw new Error('Enter an IPv6 network, a prefix length of 1–128 and an IPv6 gateway.');}
   else if(!validIPv4(net)||!validMask(mask)||mask==='0.0.0.0'||!validIPv4(gw))throw new Error('Enter an IPv4 network, a netmask (not 0.0.0.0) and an IPv4 gateway.');
   const rows=list(state.data[v6?'routes6cfg':'routes4cfg']?.data),index=Math.max(0,...rows.map(r=>Number(r.index)||0))+1;
   await confirmAction('Add this static route?',`${net} ${v6?'/'+mask:mask} via ${gw}. The firmware applies it immediately, without the 90-second rollback. A wrong route can make parts of your network unreachable from the access point.`,async()=>{await saveRoutes(v6,[...rows,{index,Network:net,[v6?'Prefix':'Netmask']:mask,Gateway:gw}]);form.reset();toast('Static route added.');});
  }else if(form.id==='admin-password-form'){
   checkNewPassword(data);if(state.pending)throw new Error('Finish the confirmation window first.');
   await verifyAdmin(data.current);const crypt=(await api('oui.ui','crypt',{data:data.password})).crypt;if(!crypt)throw new Error('The firmware could not hash the password.');
   const r=await api('data_repo.weboui','loginpwd_set',{login:{password:crypt}},30000);if(r?.status===false)throw new Error('The firmware rejected the new password.');
   form.reset();toast('Admin password changed. Use it next time you sign in.');
  }else if(form.id==='root-password-form'){
   checkNewPassword(data);if(state.pending)throw new Error('Finish the confirmation or SSH window first.');
   await confirmAction('Change the root password?','The root password is used for SSH maintenance. Update AX3000C_ADMIN_PASSWORD for the SSH helper on your computer afterwards.',async()=>{await verifyAdmin(data.current);await backend('root_password',{password:data.password},30000);form.reset();toast('Root password changed.');});
  }else if(form.id==='schedule-form'){
   const [hour,minute]=data.time.split(':').map(Number),days=data.days.split(',').map(Number);
   await confirmAction('Save this scheduled action?',`${scheduleActions[data.action]} at ${data.time} (${days.length===7?'every day':days.map(d=>['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][d]).join(', ')}) in the router’s local timezone. It runs without an open browser. Radio-off and restart actions disconnect clients.`,async()=>{await backend('schedule_add',{schedule:{action:data.action,hour,minute,days,enabled:true}});state.schedules=(await backend('schedule_list')).schedules;render();toast('Schedule saved on the AP.');});
  }
 }catch(error){toast(error.message,true);if(form.id==='diagnostic-form'){state.diagOutput=error.message;if($('#diagnostic-output'))$('#diagnostic-output').textContent=error.message;}}
});

$('#review-button').addEventListener('click',review);
$('#discard-button').addEventListener('click',()=>{if(state.pending)return toast('Undo or keep the active settings first.',true);draft.clear();render();});
$('#refresh-button').addEventListener('click',()=>refresh(true));
$('#menu-button').addEventListener('click',()=>{$('#sidebar').classList.toggle('open');$('#scrim').classList.toggle('open');});
$('#scrim').addEventListener('click',closeMenu);
$('#orbit-version').textContent=`Orbit ${ORBIT_VERSION}`;
$$('[data-icon]').forEach(el=>el.insertAdjacentHTML('afterbegin',icon(el.dataset.icon)));$$('[data-brand]').forEach(el=>el.outerHTML=brandMark());
const setTheme=theme=>{document.documentElement.dataset.theme=theme;localStorage.setItem('orbit_theme',theme);$('#theme-button').innerHTML=icon(theme==='dark'?'sun':'moon');$('#theme-button').setAttribute('aria-label',`Switch to ${theme==='dark'?'light':'dark'} theme`);};
setTheme(localStorage.getItem('orbit_theme')||'dark');
$('#theme-button').addEventListener('click',()=>setTheme(document.documentElement.dataset.theme==='dark'?'light':'dark'));
$('#logout-button').addEventListener('click',async()=>{if(state.pending)return toast('Finish the confirmation or SSH window before signing out.',true);localStorage.removeItem('orbit_last_applied');await api('session','destroy').catch(()=>{});sessionStorage.removeItem('orbit_sid');if(sessionStorage.getItem('sid')===state.sid)sessionStorage.removeItem('sid');state.sid='';draft.clear();state.config={};state.data={};$('#page').innerHTML='';showLogin();});
function enter(){const el=$('#page');el.classList.remove('entering');void el.offsetWidth;el.classList.add('entering');clearTimeout(enter.timer);enter.timer=setTimeout(()=>el.classList.remove('entering'),600);}
function navigate(){state.page=pages[location.hash.slice(1)]?location.hash.slice(1):'overview';closeMenu();render();enter();if(state.authenticated&&['diagnostics','system'].includes(state.page))refresh(true);}
window.addEventListener('hashchange',navigate);
window.addEventListener('beforeunload',event=>{if(draft.list().length&&!state.pending){event.preventDefault();event.returnValue='';}});
setInterval(()=>{if(document.visibilityState==='visible')refresh(false);},15000);
setInterval(updatePending,1000);
navigate();if(await authenticate())await refresh(true);

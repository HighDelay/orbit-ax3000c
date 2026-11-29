export const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, x => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
export const equal = (a,b) => JSON.stringify(a) === JSON.stringify(b);
export const meaningful = row => Object.fromEntries(Object.entries(row || {}).filter(([k]) => !k.startsWith('.')));
export function bytes(n, rate=false) {
  if (n===null||n===undefined||n===''||!Number.isFinite(Number(n))) return '—';
  n=Number(n); const units=rate?['B/s','KB/s','MB/s','GB/s']:['B','KB','MB','GB','TB'];let i=0;
  while(Math.abs(n)>=1000&&i<units.length-1){n/=1000;i++;}
  return `${n.toFixed(i?1:0)} ${units[i]}`;
}
export function duration(n) { n=Math.max(0,Number(n)||0);return n>=86400?`${Math.floor(n/86400)}d ${Math.floor(n/3600)%24}h`:n>=3600?`${Math.floor(n/3600)}h ${Math.floor(n/60)%60}m`:`${Math.floor(n/60)}m ${Math.floor(n)%60}s`; }
export function validIPv4(s) { return /^(\d{1,3}\.){3}\d{1,3}$/.test(s) && s.split('.').every(x=>Number(x)<=255&&String(Number(x))===x); }
export function validIP(s) {
 if(validIPv4(s))return true;
 if(typeof s!=='string'||!s.includes(':')||!/^[a-fA-F0-9:]+$/.test(s)||s.length>39||s.includes(':::'))return false;
 if((s.match(/::/g)||[]).length>1)return false;
 const pieces=s.split('::');
 if(pieces.length===1)return s.split(':').length===8&&s.split(':').every(x=>/^[a-fA-F0-9]{1,4}$/.test(x));
 const groups=pieces.flatMap(x=>x?x.split(':'):[]);
 return groups.length<8&&groups.every(x=>/^[a-fA-F0-9]{1,4}$/.test(x));
}
export function validMask(s) { if(!validIPv4(s))return false;const bits=s.split('.').map(x=>Number(x).toString(2).padStart(8,'0')).join('');return /^1+0*$/.test(bits); }
export function validPort(s) {return /^\d{1,5}$/.test(s)&&Number(s)>0&&Number(s)<=65535;}
export function validateField(config, option, value) {
 const v=String(value);
 if((Array.isArray(value)?value:[value]).some(x=>/[\x00-\x1f\x7f]/.test(String(x))))return 'Use entries without control characters.';
 if(option==='ssid'&&(new TextEncoder().encode(v).length<1||new TextEncoder().encode(v).length>32))return 'SSID must contain 1–32 bytes.';
 if(['key','sae_password'].includes(option)&&!((new TextEncoder().encode(v).length>=8&&new TextEncoder().encode(v).length<=63)||option==='key'&&/^[a-fA-F0-9]{64}$/.test(v)))return 'Use 8–63 bytes (or a 64-digit hexadecimal key for WPA2).';
 if(option==='hostname'&&!(config==='network'&&v==='')&&!/^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/.test(v))return 'Use a hostname of 1–63 letters, digits or hyphens.';
 if(option==='timezone'&&!/^[A-Za-z0-9+,:.\/<>-]{1,100}$/.test(v))return 'Enter a POSIX timezone such as ICT-7.';
 if(option==='zonename'&&!/^[A-Za-z][A-Za-z0-9_+\/ -]{0,79}$/.test(v))return 'Enter a timezone name such as Asia/Ho Chi Minh.';
 if(['ipaddr','gateway'].includes(option)&&v&&!validIPv4(v))return 'Enter a valid IPv4 address.';
 if(option==='netmask'&&!validMask(v))return 'Enter a contiguous IPv4 subnet mask.';
 if(option==='dns'&&Array.isArray(value)&&value.some(x=>!validIP(x)))return 'Enter IP addresses, one per line.';
 if(option==='server'&&Array.isArray(value)&&value.some(x=>!/^[A-Za-z0-9][A-Za-z0-9.:-]{0,252}$/.test(x)))return 'Enter NTP hostnames or IP addresses, one per line.';
 if(option==='txpower'&&v!==''&&(!/^\d+$/.test(v)||Number(v)>3000||Number(v)%100!==0))return 'Choose a supported transmit power from 0–30 dBm.';
 if(['beacon_int','bintval'].includes(option)&&(!/^\d+$/.test(v)||Number(v)<40||Number(v)>1000))return 'Beacon interval must be 40–1000 TU.';
 if(option==='dtim_period'&&(!/^\d+$/.test(v)||Number(v)<1||Number(v)>255))return 'DTIM must be 1–255.';
 if(option==='maxsta'&&(!/^\d+$/.test(v)||Number(v)>512))return 'Client limit must be 0–512; 0 uses the firmware default.';
 if(['dest_port','src_port'].includes(option)&&v&&!v.split(/[ ,]+/).every(part=>part.includes('-')?part.split('-').length===2&&part.split('-').every(validPort)&&Number(part.split('-')[0])<=Number(part.split('-')[1]):validPort(part)))return 'Use ports or port ranges from 1–65535.';
 if(['src_ip','dest_ip'].includes(option)&&v&&!v.split(/\s+/).every(ip=>{const [host,prefix,...rest]=ip.split('/');return !rest.length&&validIP(host)&&(prefix===undefined||/^\d+$/.test(prefix)&&Number(prefix)<=(host.includes(':')?128:32));}))return 'Use IP addresses or CIDR networks.';
 if(option==='rts'&&(!/^\d+$/.test(v)||Number(v)<1||Number(v)>2347))return 'RTS threshold must be 1–2347.';
 if(['Time','StartTime','EndTime'].includes(option)&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(v))return 'Use a 24-hour time such as 06:00.';
 if(option==='log_ip'&&v&&!validIP(v))return 'Enter the syslog server’s IP address.';
 if(option==='log_port'&&v&&!validPort(v))return 'Use a port from 1–65535.';
 if(option==='mtu'&&(!/^\d+$/.test(v)||Number(v)<1280||Number(v)>1500))return 'MTU must be 1280–1500.';
 return '';
}
export class Draft {
 constructor(){this.changes=new Map();}
 set(config,section,option,oldValue,newValue,label=option){
   const key=[config,section,option].join('/');
   if(equal(oldValue,newValue)||!Array.isArray(oldValue)&&!Array.isArray(newValue)&&typeof oldValue!=='object'&&typeof newValue!=='object'&&String(oldValue??'')===String(newValue??'')){this.changes.delete(key);return;}
   const error=validateField(config,option,newValue);
   this.changes.set(key,{config,section,option,oldValue,newValue,label,error,secret:['key','sae_password','password'].includes(option)});
 }
 get(config,section,option,fallback){return this.changes.get([config,section,option].join('/'))?.newValue??fallback;}
 list(){return [...this.changes.values()];}
 clear(){this.changes.clear();}
}
export class RPCError extends Error {constructor(message,code){super(message);this.code=code;}}
export async function rpc(sid,object,method,params={},timeout=12000){
 const response=await fetch('/ubus',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'call',params:[sid||'0'.repeat(32),object,method,params]}),signal:AbortSignal.timeout(timeout)});
 if(!response.ok)throw new RPCError(`Router returned HTTP ${response.status}`,response.status);
 const result=await response.json();
 if(result.error)throw new RPCError(result.error.message,result.error.code);
 if(!result.result||result.result[0]!==0)throw new RPCError(({6:'Permission denied',4:'Not found',3:'Method not found',7:'Request timed out'})[result.result?.[0]]||`Router API status ${result.result?.[0]}`,result.result?.[0]);
 return result.result[1]||{};
}
export async function pool(tasks,limit=3){const result={};const entries=Object.entries(tasks);await Promise.all(Array.from({length:Math.min(limit,entries.length)},async()=>{while(entries.length){const [key,fn]=entries.shift();try{result[key]={value:await fn()};}catch(error){result[key]={error:error.message};}}}));return result;}
export function svgChart(series,{height=150,labels=true,minZero=true,format=null}={}){
 const colors=['var(--accent)','var(--blue)','var(--amber)','var(--green)','#c57590','#4ba99e'];
 const valid=series.flatMap(s=>s.values.filter(Number.isFinite));if(!valid.length)return '<div class="empty-chart">Collecting samples…</div>';
 let min=minZero?0:Math.floor(Math.min(...valid)-2),max=Math.max(...valid)*(minZero?1.15:1)+(!minZero?2:0);if(max<=min)max=min+1;
 const width=800,top=12,bottom=height-4,plot=bottom-top,x=(j,n)=>(j/Math.max(1,n-1)*width).toFixed(1),y=v=>(bottom-(v-min)/(max-min)*plot).toFixed(1);
 const grid=[0,.5,1].map(f=>`<line x1="0" y1="${top+plot*f}" x2="800" y2="${top+plot*f}" class="chart-grid"/>`).join('');
 const lines=series.map((s,i)=>{
  const pts=s.values.map((v,j)=>Number.isFinite(v)?[x(j,s.values.length),y(v)]:null).filter(Boolean),color=colors[i%colors.length];if(!pts.length)return '';
  const line=pts.map(p=>p.join(',')).join(' '),area=`${pts[0][0]},${bottom} ${line} ${pts.at(-1)[0]},${bottom}`;
  return `<polygon points="${area}" style="fill:${color}" class="chart-area"/><polyline points="${line}" style="fill:none;stroke:${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`;
 }).join('');
 const scale=format?`<span class="chart-scale top">${escapeHTML(format(max))}</span><span class="chart-scale mid">${escapeHTML(format((max+min)/2))}</span>`:'';
 return `<div class="chart-box">${scale}<svg class="chart" role="img" aria-label="${escapeHTML(series.map(s=>s.name).join(', '))} chart" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none">${grid}${lines}</svg></div>${labels?'<div class="chart-legend">'+series.map((s,i)=>`<span><i style="background:${colors[i%colors.length]}"></i>${escapeHTML(s.name)}</span>`).join('')+'</div>':''}`;
}

// Browser checks for the router-mode editors (Network & DNS -> Router features).
// No router setting is ever changed: every save call is intercepted in the
// browser and answered locally. Router mode is simulated by answering op-mode.
//   AX3000C_HOST=... AX3000C_TEST_SID=... node owner-studio/check-router-mode.mjs
// ORBIT_URL can point at a preview server instead of the device.
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
const HOST=process.env.AX3000C_HOST;if(!HOST)throw new Error('Set AX3000C_HOST to the access point address');
const URL=process.env.ORBIT_URL||`http://${HOST}/owner/`;
const SETTERS=/(_set|"set")"?,/;
const browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true});
const checks=[],pass=n=>{checks.push(n);console.log('PASS '+n);};
async function session(mode,fakeLists={}){
 const ctx=await browser.newContext({viewport:{width:1440,height:1000}});
 await ctx.addInitScript(sid=>sessionStorage.setItem('orbit_sid',sid),process.env.AX3000C_TEST_SID);
 const page=await ctx.newPage(),errors=[],sent=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/ubus',async route=>{
  const body=route.request().postData()||'';let call=null;try{call=JSON.parse(body);}catch{}
  const [,object,method,params]=call?.params||[];
  if(object==='op-mode'&&method==='get'&&mode)return route.fulfill({contentType:'application/json',body:JSON.stringify({jsonrpc:'2.0',id:1,result:[0,{mode}]})});
  if(fakeLists[method])return route.fulfill({contentType:'application/json',body:JSON.stringify({jsonrpc:'2.0',id:1,result:[0,fakeLists[method]]})});
  if(object&&(/_set$/.test(method)||(object==='alg'||object==='ddns')&&method==='set')){sent.push({object,method,params});return route.fulfill({contentType:'application/json',body:JSON.stringify({jsonrpc:'2.0',id:1,result:[0,{status:true}]})});}
  return route.continue();
 });
 await page.goto(URL);await page.locator('.stat-card').first().waitFor({timeout:30000});
 await page.goto(URL+'#network');await page.waitForTimeout(4000);
 await page.locator('[data-action="page-tab"][data-tab="router"]').click();await page.waitForTimeout(500);
 return {page,ctx,errors,sent};
}
const confirm=async page=>{await page.locator('#action-dialog').waitFor({state:'visible'});await page.locator('#action-confirm').click();await page.waitForTimeout(700);};
try{
 // 1. The real unit reports bridge mode: everything is locked and nothing is sent.
 {const {page,ctx,errors,sent}=await session(null);
  assert.equal(await page.locator('fieldset.rf-lock').getAttribute('disabled'),'');
  assert(await page.locator('#rf-portfwd-form button[type="submit"]').isDisabled());
  assert(await page.locator('#rf-alg-form input').first().isDisabled());
  assert((await page.locator('#page').innerText()).includes('Orbit keeps their controls locked'));
  assert(await page.locator('.rf-lock .pill',{hasText:'Untested'}).count()>=5);
  await page.locator('#rf-portfwd-form button[type="submit"]').click({force:true}).catch(()=>{});await page.waitForTimeout(500);
  assert.deepEqual(sent,[]);assert.deepEqual(errors,[]);await ctx.close();
  pass('Bridge mode locks every router-mode control and sends nothing');}
 // 2. Simulated router mode: forms produce the stock payloads.
 {const fake={portfwd_get:{redirect:[{_idx:'cfg01',name:'1_1',enabled:true,proto:'tcp',src_dport:'8080',dest_port:'80',dest_ip:'192.168.1.20'}]},websitefilter_get:{blocking_list:[{_idx:'cfg02',website:'example.org',ip:['ALL']}]}};
  const {page,ctx,errors,sent}=await session('pppoe',fake);
  assert.equal(await page.locator('fieldset.rf-lock').getAttribute('disabled'),null);
  assert((await page.locator('#page').innerText()).includes('have not been tested'));
  const f=page.locator('#rf-portfwd-form');await f.locator('select[name="proto"]').selectOption('tcp udp');await f.locator('input[name="src_dport"]').fill('8000-8100');await f.locator('input[name="dest_ip"]').fill('192.168.1.30');await f.locator('input[name="dest_port"]').fill('443');
  await f.locator('button[type="submit"]').click();await confirm(page);
  let s=sent.at(-1);assert.equal(s.method,'portfwd_set');const add=s.params.redirect[0];
  assert.equal(add._method,'add');assert.equal(add._idx,'');assert.equal(add.proto,'tcp udp');assert.equal(add.src_dport,'8000-8100');assert.equal(add.dest_ip,'192.168.1.30');assert.equal(add.enabled,true);assert.match(add.name,/^\d+_\d+$/);
  await page.locator('[data-action="rf-toggle"][data-kind="portfwd"]').click();await confirm(page);
  s=sent.at(-1);assert.equal(s.params.redirect[0]._method,'update');assert.equal(s.params.redirect[0].enabled,false);assert.equal(s.params.redirect[0]._idx,'cfg01');
  await page.locator('[data-action="rf-delete"][data-kind="portfwd"]').click();await confirm(page);
  assert.equal(sent.at(-1).params.redirect[0]._method,'del');
  pass('Port forwarding add, toggle and remove send the stock delta format');
  await page.locator('[data-action="rf-delete"][data-kind="website"]').click();await confirm(page);
  s=sent.at(-1);assert.equal(s.method,'websitefilter_set');assert.equal(s.params.blocking_list[0]._method,'del');assert(!('_idx' in s.params.blocking_list[0]));
  const w=page.locator('#rf-website-form');await w.locator('input[name="website"]').fill('Example.COM');await w.locator('button[type="submit"]').click();await confirm(page);
  assert.deepEqual(sent.at(-1).params.blocking_list[0],{website:'example.com',ip:['ALL'],_method:'add'});
  pass('Website filtering drops _idx like the stock page and defaults to all devices');
  const pc=page.locator('#rf-parental-form');await pc.locator('input[name="name"]').fill('Bedtime');await pc.locator('input[name="mac"]').fill('02:00:5E:00:53:01');
  await pc.locator('input[name="Sat"]').uncheck();await pc.locator('input[name="Sun"]').uncheck();
  await pc.locator('button[type="submit"]').click();await confirm(page);
  s=sent.at(-1).params.blocking_list[0];assert.equal(s.mac,'02:00:5e:00:53:01');assert.deepEqual(s.weekdays,['Mon','Tue','Wed','Thu','Fri']);assert.equal(s.start,'22:00');assert.equal(s._method,'add');
  const dh=page.locator('#rf-dhcp-form');await dh.locator('input[name="mac"]').fill('02:00:5e:00:53:02');await dh.locator('input[name="ip"]').fill('192.168.1.40');await dh.locator('button[type="submit"]').click();await confirm(page);
  assert.deepEqual(sent.at(-1).params.host[0],{mac:'02:00:5e:00:53:02',ip:'192.168.1.40',_idx:'',_method:'add'});
  pass('Parental control and DHCP reservations send validated rows');
  await page.locator('#rf-dmz-form input[name="enabled"]').check({force:true});await page.locator('#rf-dmz-form input[name="dest_ip"]').fill('192.168.1.50');await page.locator('#rf-dmz-form button[type="submit"]').click();await confirm(page);
  assert.equal(sent.at(-1).params.dmz_v4.enabled,true);assert.equal(sent.at(-1).params.dmz_v4.dest_ip,'192.168.1.50');
  await page.locator('#rf-alg-form button[type="submit"]').click();await confirm(page);
  s=sent.at(-1);assert.equal(s.object,'alg');assert(Object.values(s.params).every(v=>v==='1'||v==='0'));assert.equal(Object.keys(s.params).length,8);
  pass('DMZ and protocol helpers send the stock objects');
  const n=sent.length;await page.locator('#rf-dmz-form input[name="enabled"]').uncheck({force:true});await page.locator('#rf-dmz-form input[name="dest_ip"]').fill('');await page.locator('#rf-dmz-form button[type="submit"]').click();await page.waitForTimeout(500);
  assert.equal(sent.length,n);assert(!await page.locator('#action-dialog').isVisible());
  pass('Turning DMZ off still requires the address the firmware validates (found with REA)');
  const before=sent.length;await page.locator('#rf-portfwd-form input[name="src_dport"]').fill('99999');await page.locator('#rf-portfwd-form button[type="submit"]').click();await page.waitForTimeout(500);
  assert.equal(sent.length,before);assert(!await page.locator('#action-dialog').isVisible());
  pass('Invalid input is rejected before anything is sent');
  assert.deepEqual(errors,[]);await ctx.close();}
}finally{await browser.close();}
console.log(`${checks.length} router-mode checks passed.`);

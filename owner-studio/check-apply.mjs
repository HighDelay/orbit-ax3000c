import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {chromium} from 'playwright-core';
const HOST=process.env.AX3000C_HOST;if(!HOST)throw new Error('Set AX3000C_HOST to the access point address');
const browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true});
const context=await browser.newContext({viewport:{width:1440,height:1000}});
await context.addInitScript(sid=>sessionStorage.setItem('orbit_sid',sid),process.env.AX3000C_TEST_SID);
const page=await context.newPage(),checks=[],mutations=[];
page.on('request',req=>{if(req.url().endsWith('/ubus'))try{const p=req.postDataJSON()?.params;if(p?.[1]==='uci'&&['set','delete','apply','rollback','confirm'].includes(p[2]))mutations.push(p[2]);}catch{}});
const pass=name=>{checks.push(name);console.log('PASS '+name);};
async function marker(){return page.evaluate(async()=>{const {rpc}=await import('/owner/core.js');return (await rpc(sessionStorage.getItem('orbit_sid'),'uci','get',{config:'system'})).values.ntp.orbit_probe;});}
async function apply(value){
 await page.evaluate(async value=>{
  const {rpc}=await import('/owner/core.js'),{stageAndApply}=await import('/owner/transaction.js'),sid=sessionStorage.getItem('orbit_sid'),call=(o,m,p)=>rpc(sid,o,m,p),values=(await call('uci','get',{config:'system'})).values;
  await stageAndApply(call,[{config:'system',section:'ntp',option:'orbit_probe',oldValue:values.ntp.orbit_probe,newValue:value,label:'Harmless rollback verification marker'}],{onPending:p=>sessionStorage.setItem('orbit_pending',JSON.stringify({...p,sid}))});
 },value);
 await page.reload();await page.locator('#pending-banner').waitFor({state:'visible'});await page.waitForTimeout(1200);
}
try{
 await page.goto(`http://${HOST}/owner/`);await page.locator('.stat-card').first().waitFor();assert.equal(await marker(),undefined);
 await apply('manual-undo');assert.equal(await marker(),'manual-undo');await page.locator('[data-action="rollback"]').click();await page.waitForFunction(()=>document.querySelector('#pending-banner').hidden);assert.equal(await marker(),undefined);pass('Reload restores the confirmation banner; Undo restores the prior configuration');
 await apply('explicit-confirm');await page.locator('[data-action="confirm"]').click();await page.waitForFunction(()=>document.querySelector('#pending-banner').hidden);assert.equal(await marker(),'explicit-confirm');pass('Keep changes requires the explicit confirmation button and retains the reviewed value');
 await apply(undefined);await page.locator('[data-action="confirm"]').click();await page.waitForFunction(()=>document.querySelector('#pending-banner').hidden);assert.equal(await marker(),undefined);pass('Verification marker removed and original system values restored');
 const at=Date.now();await apply('automatic-rollback');assert.equal(await marker(),'automatic-rollback');const index=mutations.length;
 console.log('Waiting for the router-owned 90-second rollback…');
 await page.waitForTimeout(Math.max(1,96000-(Date.now()-at)));
 const saved=await page.evaluate(async sid=>{const {rpc}=await import('/owner/core.js');return (await rpc(sid,'uci','get',{config:'system'})).values.ntp.orbit_probe;},process.env.AX3000C_VERIFY_SID);
 assert.equal(saved,undefined);assert(!mutations.slice(index).includes('rollback'));assert(!mutations.slice(index).includes('confirm'));pass('Router automatically restores configuration after 90 seconds without a browser confirm or rollback request');
 await page.waitForFunction(()=>document.querySelector('#pending-banner').hidden,null,{timeout:12000});assert.equal(await marker(),undefined);pass('Expired confirmation banner clears, restored staged edits are discarded and the UI re-reads saved configuration');
}finally{
 await fs.writeFile(new URL('../studio-apply-results.json',import.meta.url),JSON.stringify({checks,mutations},null,2));await browser.close();
}

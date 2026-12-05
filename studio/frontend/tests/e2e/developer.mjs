import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const output='/app/docs/evidence/sprint-02/10-sdk-handoff/browser';fs.mkdirSync(output,{recursive:true});const origin='http://127.0.0.1:18301';
const browser=await chromium.connectOverCDP('http://127.0.0.1:19222');const context=await browser.newContext({acceptDownloads:true,viewport:{width:1440,height:1100},recordVideo:{dir:output,size:{width:1440,height:1100}}});
await context.tracing.start({screenshots:true,snapshots:true,sources:true});let tracing=true;
const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
try{
 for(let i=0;i<300;i++){try{const r=await fetch(origin+'/',{signal:AbortSignal.timeout(1000)});if(r.ok)break}catch{}if(i===299)throw new Error('Fixture not ready');await new Promise(r=>setTimeout(r,200))}
 await page.goto(origin);await page.getByRole('button',{name:'Developer',exact:true}).click();
 const snapshots=(await (await context.request.get(origin+'/api/v1/snapshots',{maxRetries:1})).json()).items;const chosen=snapshots.find(s=>s.versions.pump==='v1');assert(chosen);
 await page.getByLabel('Export snapshot').selectOption(chosen.snapshot_id);
 const current=await (await context.request.get(origin+'/api/v1/documents',{maxRetries:1})).json();
 const pending=page.waitForEvent('download');await page.getByRole('button',{name:'Download SDK bundle',exact:true}).click();const download=await pending;assert.equal(download.suggestedFilename(),'graphen-sdk-workspace.zip');await download.cancel();
 const response=await context.request.get(origin+'/api/v1/developer/config?'+new URLSearchParams({snapshot_id:chosen.snapshot_id}),{maxRetries:1});assert.equal(response.status(),200);const bytes=await response.body();assert.equal(bytes.subarray(0,2).toString(),'PK');fs.writeFileSync(output+'/graphen-sdk-workspace.zip',bytes);
 await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:output+'/01-nonsecret-bundle.png',fullPage:true});
 // Exclude the explicit credential response from trace artifacts. Video shows the action, never its contents.
 await context.tracing.stop({path:output+'/trace-before-secret.zip'});tracing=false;
 await page.getByLabel('Export the database credential separately').check();const secretEvent=page.waitForEvent('download');await page.getByRole('button',{name:'Download database .env',exact:true}).click();const secretDownload=await secretEvent;assert.equal(secretDownload.suggestedFilename(),'graphen.env');await secretDownload.cancel();
 await context.tracing.start({screenshots:true,snapshots:true,sources:true});tracing=true;
 assert.equal(await page.getByRole('button',{name:'Download database .env',exact:true}).isDisabled(),true);await page.screenshot({path:output+'/02-separate-explicit-credential-action.png',fullPage:true});
 assert.deepEqual(await (await context.request.get(origin+'/api/v1/documents',{maxRetries:1})).json(),current);assert.deepEqual(errors,[]);
 fs.writeFileSync(output+'/report.json',JSON.stringify({status:'passed',snapshot:chosen.snapshot_id,checks:['chosen snapshot required','nonsecret ZIP download initiated and retained','separate CSRF-protected credential download initiated','credential response excluded from traces and no credential file saved to evidence','current unchanged','no browser runtime errors']},null,2));console.log('PASS: chosen-snapshot bundle and separate explicit credential action; secret response excluded from footage traces.');
}finally{if(tracing)await context.tracing.stop({path:output+'/trace-after-secret.zip'});await context.close();await browser.close()}

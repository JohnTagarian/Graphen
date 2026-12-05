import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const output='/app/docs/evidence/sprint-02/07-version-lifecycle/browser';fs.mkdirSync(output,{recursive:true});
const origin='http://127.0.0.1:18301';
const browser=await chromium.connectOverCDP('http://127.0.0.1:19222');
const context=await browser.newContext({viewport:{width:1440,height:1100},recordVideo:{dir:output,size:{width:1440,height:1100}}});
await context.tracing.start({screenshots:true,snapshots:true,sources:true});
const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
async function jobSubmit(path,button){const pending=page.waitForResponse(r=>r.url()===origin+'/api/v1'+path&&r.request().method()==='POST');await button.click();const response=await pending;assert.equal(response.status(),202);const ref=await response.json();const view=page.locator('.job').filter({hasText:ref.job_id});await view.locator('strong').filter({hasText:'completed'}).waitFor({timeout:30000});return ref.job_id}
async function importVersion(version,text){await page.getByLabel('Document file').setInputFiles({name:'pump-'+version+'.txt',mimeType:'text/plain',buffer:Buffer.from(text)});await page.getByRole('button',{name:'Upload file',exact:true}).click();await page.getByText('pump-'+version+'.txt',{exact:true}).waitFor();const preparation=page.waitForResponse(r=>r.url().includes('/prepare')&&r.request().method()==='POST');await page.getByRole('button',{name:'Prepare preview',exact:true}).click();await preparation;await page.getByRole('heading',{name:'Saved chunk preview'}).waitFor({timeout:15000});await page.getByLabel('Document ID',{exact:true}).fill('pump');await page.getByLabel('Version',{exact:true}).fill(version);await page.getByLabel('Allow extraction requests (may incur cost)').check();await jobSubmit('/imports',page.getByRole('button',{name:'Import document',exact:true}));await page.getByRole('button',{name:'Versions for pump',exact:true}).waitFor();await page.getByRole('button',{name:'Versions for pump',exact:true}).click();await page.getByRole('button',{name:'Activate '+version,exact:true}).waitFor()}
async function activate(version){await page.getByRole('button',{name:'Activate '+version,exact:true}).click();return await jobSubmit('/activations',page.getByRole('button',{name:'Confirm activation',exact:true}))}
try{
 for(let i=0;i<50;i++){try{const r=await fetch(origin+'/',{signal:AbortSignal.timeout(1000)});if(r.ok)break}catch{}if(i===49)throw new Error('Fixture not ready');await new Promise(r=>setTimeout(r,200))}
 await page.goto(origin);await page.getByRole('button',{name:'Documents',exact:true}).click();
 await importVersion('v1','P7 uses ceramic.');await page.getByText('No current version',{exact:true}).waitFor();
 await page.screenshot({path:output+'/01-ready-is-not-current.png',fullPage:true});
 await activate('v1');await page.getByRole('cell',{name:'Current',exact:true}).waitFor();
 await page.screenshot({path:output+'/02-v1-current.png',fullPage:true});
 await importVersion('v2','P7 uses steel.');
 const v2=page.getByRole('row').filter({has:page.getByRole('cell',{name:'v2',exact:true})});assert.equal(await v2.getByRole('cell',{name:'Current',exact:true}).count(),0);
 await page.screenshot({path:output+'/03-v2-ready-v1-current.png',fullPage:true});
 // Explicit stale CAS submission through the same protected API; no user database or paid provider.
 const csrf=(await (await context.request.get(origin+'/api/v1/session')).json()).csrf_token;
 const response=await context.request.post(origin+'/api/v1/activations',{headers:{Origin:origin,'X-CSRF-Token':csrf,'Idempotency-Key':crypto.randomUUID()},data:{document_id:'pump',version:'v2',expected_current:null}});assert.equal(response.status(),202);
 const stale=(await response.json()).job_id;
 for(let i=0;i<100;i++){const job=await (await context.request.get(origin+'/api/v1/jobs/'+stale)).json();if(job.state==='failed'){assert.equal(job.error.code,'VERSION_CONFLICT');break}if(i===99)throw new Error('stale CAS did not fail');await new Promise(r=>setTimeout(r,100))}
 const last=await activate('v2');await page.getByRole('row').filter({has:page.getByRole('cell',{name:'v2',exact:true})}).getByRole('cell',{name:'Current',exact:true}).waitFor();
 await page.getByRole('button',{name:'Activity',exact:true}).click();await page.getByRole('button',{name:stale,exact:true}).click();await page.getByRole('alert').filter({hasText:'Version or expected current changed'}).waitFor();
 await page.screenshot({path:output+'/04-stale-activation-failed.png',fullPage:true});
 await page.getByRole('button',{name:last,exact:true}).click();await page.getByRole('heading',{name:'Saved result',exact:true}).waitFor();
 const before=(await (await context.request.get(origin+'/api/v1/jobs')).json()).items.length;
 await page.reload();await page.getByRole('heading',{name:'Saved result',exact:true}).waitFor();
 assert.equal((await (await context.request.get(origin+'/api/v1/jobs')).json()).items.length,before);
 await page.screenshot({path:output+'/05-saved-receipt-after-refresh.png',fullPage:true});assert.deepEqual(errors,[]);
 fs.writeFileSync(output+'/report.json',JSON.stringify({status:'passed',database:'marked test-owned Neo4j at 18887',models:'deterministic extractor/embedder; no paid model calls',checks:['v1 ready not current','explicit v1 activation','v2 ready keeps v1 current','stale CAS fails','explicit v2 activation','saved receipt after refresh','no resubmission on refresh','no browser runtime errors']},null,2));
 console.log('PASS: real Neo4j import / activation / stale CAS / refreshed saved receipt; deterministic models.');
}finally{await context.tracing.stop({path:output+'/trace.zip'});await context.close();await browser.close()}

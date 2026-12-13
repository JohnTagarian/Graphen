import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const output='/app/docs/evidence/sprint-02/08-query-evidence/browser';fs.mkdirSync(output,{recursive:true});const origin='http://127.0.0.1:18301';
const browser=await chromium.connectOverCDP('http://127.0.0.1:19222');
const context=await browser.newContext({viewport:{width:1440,height:1100},recordVideo:{dir:output,size:{width:1440,height:1100}}});
await context.tracing.start({screenshots:true,snapshots:true,sources:true});
const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
async function ask(){const pending=page.waitForResponse(r=>r.url()===origin+'/api/v1/queries'&&r.request().method()==='POST');await page.getByRole('button',{name:'Run query',exact:true}).click();const response=await pending;assert.equal(response.status(),202);const id=(await response.json()).job_id;await page.locator('.job').filter({hasText:id}).locator('strong').filter({hasText:'completed'}).waitFor({timeout:30000});await page.getByRole('heading',{name:'Saved execution',exact:true}).waitFor();return id}
try{
 for(let i=0;i<300;i++){try{const r=await fetch(origin+'/',{signal:AbortSignal.timeout(1000)});if(r.ok)break}catch{}if(i===299)throw new Error('Fixture not ready');await new Promise(r=>setTimeout(r,200))}
 await page.goto(origin);await page.getByRole('link',{name:'Playground',exact:true}).click();await page.getByLabel('Question',{exact:true}).fill('What material does P7 use?');
 await page.getByLabel('Allow answer generation (may incur cost)').check();await ask();
 await page.getByRole('button',{name:'pump · v1 · input 0',exact:true}).click();await page.getByRole('heading',{name:'Verified source',exact:true}).waitFor();
 await page.getByText(/pump-v1.pdf · Page 1/).waitFor();await page.screenshot({path:output+'/01-current-answer-page1.png',fullPage:true});
 const snapshots=(await (await context.request.get(origin+'/api/v1/snapshots')).json()).items;
 const v2=snapshots.find(s=>s.versions.pump==='v2');const empty=snapshots.find(s=>Object.keys(s.versions).length===0);assert(v2&&empty);
 const oldSnapshot=await page.locator('section').filter({has:page.getByRole('heading',{name:'Saved execution',exact:true})}).first().locator('code').first().textContent();
 await page.getByLabel('Query snapshot').selectOption(v2.snapshot_id);
 assert.notEqual(oldSnapshot,v2.snapshot_id);await page.getByText(/pump-v1.pdf · Page 1/).waitFor();
 await page.screenshot({path:output+'/02-form-scope-does-not-rewrite-answer.png',fullPage:true});
 await page.getByRole('group',{name:'Retrieval'}).getByRole('radio',{name:'Vector',exact:true}).check();await page.getByLabel('Output').selectOption('chunks');await ask();
 await page.getByRole('button',{name:'pump · v2 · input 0',exact:true}).waitFor();await page.getByRole('button',{name:'pump · v2 · input 0',exact:true}).click();await page.getByText(/pump-v2.pdf · Page 2/).waitFor();
 await page.screenshot({path:output+'/03-explicit-v2-vector-page2.png',fullPage:true});
 const runId=new URL(page.url()).searchParams.get('run');const run=await (await context.request.get(origin+'/api/v1/queries/'+runId)).json();const chunk=run.result.chunks[0];const occurrence=chunk.sources[0];
 const mapped=await (await context.request.get(origin+'/api/v1/queries/'+runId+'/source?'+new URLSearchParams({chunk_id:chunk.chunk_id,occurrence_id:occurrence.occurrence_id}))).json();
 assert.match(mapped.upload_id,/^[a-f0-9-]{36}$/);fs.unlinkSync('/app/.scratch/ui-fixture08/uploads/'+mapped.upload_id+'/original');
 assert.equal((await context.request.get(origin+'/api/v1/uploads/'+mapped.upload_id+'/original')).status(),404);
 const before=(await (await context.request.get(origin+'/api/v1/queries')).json()).items.length;
 await page.reload();await page.getByRole('button',{name:'pump · v2 · input 0',exact:true}).waitFor();await page.getByRole('button',{name:'pump · v2 · input 0',exact:true}).click();await page.getByText(/pump-v2.pdf · Page 2/).waitFor();
 assert.equal((await (await context.request.get(origin+'/api/v1/queries')).json()).items.length,before);await page.screenshot({path:output+'/04-saved-evidence-after-original-missing.png',fullPage:true});
 await page.getByLabel('Query snapshot').selectOption(empty.snapshot_id);await page.getByLabel('Output').selectOption('chunks');await page.getByLabel('Question',{exact:true}).fill('No corpus question');await ask();await page.getByRole('heading',{name:'No evidence found',exact:true}).waitFor();
 await page.screenshot({path:output+'/05-no-evidence-completed.png',fullPage:true});assert.deepEqual(errors,[]);
 fs.writeFileSync(output+'/report.json',JSON.stringify({status:'passed',database:'marked test-owned Neo4j',models:'deterministic extraction, embedding and synthesis; no paid calls',missingOriginalHttpStatus:404,checks:['graph current answer with page1','form snapshot change keeps old answer','explicit v2 vector chunks page2','missing original retains saved text','refresh does not rerun','empty snapshot completes no_evidence','no browser runtime errors']},null,2));
 console.log('PASS: graph/vector snapshot queries, verified PDF pages, saved evidence after original 404, no_evidence completed.');
}finally{await context.tracing.stop({path:output+'/trace.zip'});await context.close();await browser.close()}

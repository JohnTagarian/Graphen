import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const output='/app/docs/evidence/sprint-02/05-worker-setup/browser';fs.mkdirSync(output,{recursive:true});
const browser=await chromium.connectOverCDP('http://127.0.0.1:19222');
const context=await browser.newContext({viewport:{width:1440,height:1100},recordVideo:{dir:output,size:{width:1440,height:1100}}});
await context.tracing.start({screenshots:true,snapshots:true,sources:true});
const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
try{
 for(let i=0;i<50;i++){try{const r=await fetch('http://127.0.0.1:18301/',{signal:AbortSignal.timeout(1000)});if(r.ok)break}catch{}if(i===49)throw new Error('Fixture not ready');await new Promise(r=>setTimeout(r,200))}
 await page.goto('http://127.0.0.1:18301');
 await page.getByRole('button',{name:'Setup',exact:true}).click();
 await page.getByLabel('Model ID',{exact:true}).fill('test/model');
 await page.getByLabel('API key',{exact:true}).fill('fixture-not-real-key');
 await page.getByLabel('Embedding model',{exact:true}).fill('test/model');
 await page.getByLabel('Revision',{exact:true}).fill('fixed');
 await page.getByLabel('Dimension',{exact:true}).fill('2');
 await page.screenshot({path:output+'/01-candidate-form.png',fullPage:true});
 await page.getByRole('button',{name:'Save candidate'}).click();
 await page.getByText('Candidate saved',{exact:true}).waitFor();
 assert.equal(await page.getByLabel('API key',{exact:true}).inputValue(),'');
 await page.getByLabel('Allow a small provider request (may incur cost)').check();
 await page.getByRole('button',{name:'Test provider',exact:true}).click();
 await page.getByText('Provider test passed for this candidate.',{exact:true}).waitFor({timeout:15000});
 await page.screenshot({path:output+'/02-provider-checked.png',fullPage:true});
 await page.getByRole('button',{name:'Initialize workspace',exact:true}).click();
 await page.locator('header .badge').filter({hasText:'ready'}).waitFor({timeout:15000});
 await page.getByText('Embedding identity locked for this installation').waitFor();
 assert.equal(await page.getByLabel('Embedding model',{exact:true}).isDisabled(),true);
 await page.screenshot({path:output+'/03-ready-locked.png',fullPage:true});
 assert.deepEqual(errors,[]);
 fs.writeFileSync(output+'/report.json',JSON.stringify({status:'passed',adapter:'test-only deterministic FakeAdapter, no DB or external provider calls',checks:['candidate form','write-only key cleared','explicit test','setup job','ready state','embedding lock','no browser runtime errors']},null,2));
 console.log('PASS: setup workflow through real HTTP and spawned worker, deterministic adapter.');
}finally{await context.tracing.stop({path:output+'/trace.zip'});await context.close();await browser.close()}

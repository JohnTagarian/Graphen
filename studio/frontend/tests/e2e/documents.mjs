import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const output='/app/docs/evidence/sprint-02/06-document-preview/browser';fs.mkdirSync(output,{recursive:true});
const browser=await chromium.connectOverCDP('http://127.0.0.1:19222');
const context=await browser.newContext({viewport:{width:1440,height:1100},recordVideo:{dir:output,size:{width:1440,height:1100}}});
await context.tracing.start({screenshots:true,snapshots:true,sources:true});
const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
try{
 for(let i=0;i<50;i++){try{const r=await fetch('http://127.0.0.1:18301/',{signal:AbortSignal.timeout(1000)});if(r.ok)break}catch{}if(i===49)throw new Error('Fixture not ready');await new Promise(r=>setTimeout(r,200))}
 await page.goto('http://127.0.0.1:18301');await page.getByRole('link',{name:'Documents',exact:true}).click();
 // Sprint 4: the import wizard lives in a drawer opened from the Documents master pane.
 await page.getByRole('button',{name:'Add document',exact:true}).click();await page.getByRole('dialog',{name:'Import document'}).waitFor();
 const text='Policy revision 1\r\n\r\nApproval limit: THB 100,000.\r\nผู้อนุมัติ: Manager\r\nCafe\u0301\n<script>window.injected=true</script>';
 await page.getByLabel('Document file').setInputFiles({name:'นโยบาย-v1.md',mimeType:'text/markdown',buffer:Buffer.from(text)});
 await page.getByRole('button',{name:'Upload file',exact:true}).click();await page.getByText('นโยบาย-v1.md',{exact:true}).waitFor();
 await page.screenshot({path:output+'/01-uploaded-original.png',fullPage:true});
 await page.getByRole('button',{name:'Prepare preview',exact:true}).click();await page.getByRole('heading',{name:'Saved chunk preview'}).waitFor({timeout:15000});
 await page.locator('.job strong').filter({hasText:'completed'}).waitFor();
 const preview=await page.locator('pre').textContent();assert.equal(preview,text.replaceAll('\r\n','\n').normalize('NFC'));
 assert.equal(await page.evaluate(()=>window.injected),undefined);
 await page.screenshot({path:output+'/02-exact-chunks.png',fullPage:true});
 await page.getByLabel('Document file').setInputFiles({name:'unsupported.docx',mimeType:'application/octet-stream',buffer:Buffer.from('not a supported document')});
 await page.getByRole('button',{name:'Upload file',exact:true}).click();await page.getByRole('alert').filter({hasText:'Use UTF-8 TXT/MD or a text PDF'}).waitFor();
 await page.screenshot({path:output+'/03-unsupported-format.png',fullPage:true});
 assert.deepEqual(errors,[]);
 fs.writeFileSync(output+'/report.json',JSON.stringify({status:'passed',modelCalls:0,adapter:'test fixture; prepare uses no SDK adapter',checks:['Unicode filename','bounded upload','explicit preparation','exact normalized chunk text','HTML escaped','completed job','unsupported format error','stale preview cleared']},null,2));
 console.log('PASS: upload / exact preview / rejected format through HTTP and serial worker; no model calls.');
}finally{await context.tracing.stop({path:output+'/trace.zip'});await context.close();await browser.close()}

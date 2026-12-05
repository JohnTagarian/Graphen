# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: studio.spec.ts >> installed local Studio lifecycle and retained results
- Location: tests/e2e/studio.spec.ts:9:1

# Error details

```
Test timeout of 180000ms exceeded.
```

```
Error: locator.fill: Test timeout of 180000ms exceeded.
Call log:
  - waiting for getByLabel('Question', { exact: true })

```

# Page snapshot

```yaml
- generic [ref=e3]:
  - complementary [ref=e4]:
    - link "G graphen STUDIO" [ref=e5] [cursor=pointer]:
      - /url: "#Overview"
      - generic [ref=e6]: G
      - text: graphen
      - generic [ref=e7]: STUDIO
    - paragraph [ref=e8]: LOCAL WORKSPACE
    - navigation [ref=e9]:
      - button "Overview" [ref=e10] [cursor=pointer]
      - button "Setup" [ref=e11] [cursor=pointer]
      - button "Documents" [ref=e12] [cursor=pointer]
      - button "Activity" [ref=e13] [cursor=pointer]
      - button "Playground" [active] [ref=e14] [cursor=pointer]
      - button "Impact" [ref=e15] [cursor=pointer]
      - button "Developer" [ref=e16] [cursor=pointer]
    - generic [ref=e17]: Runs on your machine
  - main [ref=e19]:
    - generic [ref=e20]:
      - generic [ref=e21]: Graphen workspace
      - generic [ref=e22]: ready
    - generic [ref=e23]:
      - generic [ref=e24]: GRAPHEN STUDIO / PLAYGROUND
      - heading "Playground" [level=1] [ref=e25]
      - paragraph [ref=e26]: Ask against current at execution or a saved snapshot. Changing this form does not change an earlier saved answer.
      - generic [ref=e27]:
        - generic [ref=e28]:
          - text: Question
          - textbox "Question" [ref=e29]: How many days of annual leave?
        - paragraph [ref=e30]: 30 / 20,000 code points
        - generic [ref=e31]:
          - generic [ref=e32]:
            - text: Retrieval
            - combobox "Retrieval" [ref=e33]:
              - option "Graph"
              - option "Vector" [selected]
          - generic [ref=e34]:
            - text: Output
            - combobox "Output" [ref=e35]:
              - option "Answer"
              - option "Chunks only" [selected]
          - generic [ref=e36]:
            - text: Top k
            - spinbutton "Top k" [ref=e37]: "5"
        - generic [ref=e38]:
          - text: Query snapshot
          - combobox "Query snapshot" [ref=e39]:
            - option "Current at worker execution" [selected]
            - option "snapshot_36801eaa57c51b8e74f7d843613e7b4dcf4c63412662f709c901bf22e9f404e6 ·"
            - option "snapshot_6dbba09837d7160482057df663797874d7a25c5a92a12a9d29ebefba29618618 · leave:v1"
            - option "snapshot_a7640f82c29d077a8f329c6c1b479ba0f6dcce7d72323fee3feb62b31aad79a6 · leave:v2"
        - button "Previous snapshots" [disabled] [ref=e40]
        - button "Next snapshots" [disabled] [ref=e41]
        - button "Run query" [ref=e42] [cursor=pointer]
      - region "Job status" [ref=e43]:
        - generic [ref=e44]: EXECUTION
        - code [ref=e45]: 6114b420-b2ca-4587-a7db-f7bfdadad4f8
        - strong [ref=e46]: completed
        - generic [ref=e47]: completed
      - generic [ref=e48]:
        - heading "Saved execution" [level=2] [ref=e49]
        - paragraph [ref=e50]: "Question: How many days of annual leave?"
        - paragraph [ref=e51]:
          - text: "Snapshot:"
          - code [ref=e52]: snapshot_a7640f82c29d077a8f329c6c1b479ba0f6dcce7d72323fee3feb62b31aad79a6
        - paragraph [ref=e53]: vector · 425 ms end-to-end query time (queue waiting excluded)
        - button "Add this question to an Impact draft" [ref=e54] [cursor=pointer]
        - generic [ref=e55]:
          - generic [ref=e56]:
            - text: SAVED RESULT
            - heading "Retrieved evidence" [level=2] [ref=e57]
            - paragraph
            - paragraph [ref=e58]: Chunks-only retrieval. No answer generation was requested.
          - heading "Retrieved chunks" [level=2] [ref=e59]
          - button "Chunk 1" [pressed] [ref=e61] [cursor=pointer]
          - article [ref=e62]:
            - generic [ref=e63]: RANK 1
            - code [ref=e64]: grc_72b49ce7459b06cbd5879286f19d53e5fe83700c1582d9aa233401971c073aac
            - generic [ref=e65]: Annual leave entitlement is 15 days.
            - group [ref=e66]:
              - generic "Saved graph facts" [ref=e67]
            - heading "Source occurrences" [level=2] [ref=e68]
            - button "leave · v2 · input 0" [ref=e69] [cursor=pointer]
      - generic [ref=e70]:
        - heading "Query history" [level=2] [ref=e71]
        - article [ref=e72]:
          - strong [ref=e73]: How many days of annual leave?
          - paragraph [ref=e74]: ok · vector · snapshot_a7640f82c29d077a8f329c6c1b479ba0f6dcce7d72323fee3feb62b31aad79a6
          - button "Open saved run 39fa2c0d-56d6-4a56-910c-b9623345d972" [ref=e75] [cursor=pointer]: Open saved result
        - article [ref=e76]:
          - strong [ref=e77]: How many days of annual leave?
          - paragraph [ref=e78]: ok · graph · snapshot_6dbba09837d7160482057df663797874d7a25c5a92a12a9d29ebefba29618618
          - button "Open saved run 5d72b4a1-61b5-48dc-929f-60048999671c" [ref=e79] [cursor=pointer]: Open saved result
        - button "Previous queries" [disabled] [ref=e80]
        - button "Next queries" [disabled] [ref=e81]
```

# Test source

```ts
  1  | import {test as base,expect,chromium,type Page} from '@playwright/test';
  2  | import fs from 'node:fs';
  3  | const origin=process.env.STUDIO_TEST_ORIGIN!;
  4  | const output=process.env.STUDIO_TEST_OUTPUT!;
  5  | const statePath=process.env.STUDIO_TEST_STATE!;
  6  | const phase=process.env.STUDIO_TEST_PHASE;
  7  | // The runner owns context/video/trace teardown; only the browser connection is external.
  8  | const test=base.extend({browser:[async({},use)=>{const browser=await chromium.connectOverCDP(process.env.STUDIO_TEST_CDP??'http://127.0.0.1:19222');await use(browser);await browser.close()},{scope:'worker'}]});
  9  | test('installed local Studio lifecycle and retained results',async({page})=>{
  10 |  expect(origin?.startsWith('http://127.0.0.1:')).toBeTruthy();expect(statePath).toBeTruthy();
  11 |  fs.mkdirSync(output,{recursive:true});
  12 |  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
  13 |  const read=async(path:string)=>page.evaluate(async url=>{const response=await fetch(url,{signal:AbortSignal.timeout(10000)});if(!response.ok)throw new Error('GET '+url+' '+response.status);return response.json()},'/api/v1'+path);
  14 |  const shot=async(name:string)=>{console.log('Checkpoint: '+name);await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:output+'/'+name+'.png',fullPage:true})};
  15 |  async function submit(path:string,button:ReturnType<Page['getByRole']>){const pending=page.waitForResponse(r=>r.url()===origin+'/api/v1'+path&&r.request().method()==='POST');await button.click();const response=await pending;expect(response.status()).toBe(202);const id=(await response.json()).job_id;await expect(page.locator('.job').filter({hasText:id}).locator('strong').filter({hasText:'completed'})).toBeVisible({timeout:60000});return id}
  16 |  async function importVersion(version:string,text:string,pdf=false){
  17 |   await page.getByRole('button',{name:'Documents',exact:true}).click();
  18 |   let buffer=Buffer.from(text);let name='leave-'+version+'.txt';
  19 |   if(pdf){name='leave-'+version+'.pdf';// Minimal valid one-page PDF with extractable Helvetica text.
  20 |    const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 300] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  21 |    const stream=`BT /F1 12 Tf 20 250 Td (${text}) Tj ET`;objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);let data='%PDF-1.4\n';const offsets=[0];for(let i=0;i<objects.length;i++){offsets.push(data.length);data+=`${i+1} 0 obj\n${objects[i]}\nendobj\n`}const xref=data.length;data+='xref\n0 6\n0000000000 65535 f \n'+offsets.slice(1).map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;buffer=Buffer.from(data);
  22 |   }
  23 |   await page.getByLabel('Document file').setInputFiles({name,mimeType:pdf?'application/pdf':'text/plain',buffer});await page.getByRole('button',{name:'Upload file',exact:true}).click();await expect(page.getByText(name,{exact:true})).toBeVisible();await page.getByRole('button',{name:'Prepare preview',exact:true}).click();await expect(page.getByRole('heading',{name:'Saved chunk preview'})).toBeVisible();await page.getByLabel('Document ID',{exact:true}).fill('leave');await page.getByLabel('Version',{exact:true}).fill(version);await page.getByLabel('Allow extraction requests (may incur cost)').check();await submit('/imports',page.getByRole('button',{name:'Import document',exact:true}));await page.getByRole('button',{name:'Versions for leave',exact:true}).click();await expect(page.getByRole('button',{name:'Activate '+version,exact:true})).toBeVisible();
  24 |  }
  25 |  async function activate(v:string){await page.getByRole('button',{name:'Activate '+v,exact:true}).click();await submit('/activations',page.getByRole('button',{name:'Confirm activation',exact:true}))}
> 26 |  async function query(snapshot='',tool='graph',answer=true){await page.getByRole('button',{name:'Playground',exact:true}).click();await page.getByLabel('Question',{exact:true}).fill('How many days of annual leave?');await page.getByLabel('Query snapshot').selectOption(snapshot);await page.getByLabel('Retrieval').selectOption(tool);await page.getByLabel('Output').selectOption(answer?'answer':'chunks');if(answer)await page.getByLabel('Allow answer generation (may incur cost)').check();const job=await submit('/queries',page.getByRole('button',{name:'Run query',exact:true}));const id=(await read('/jobs/'+job)).result_ref.id;await expect.poll(()=>new URL(page.url()).searchParams.get('run')).toBe(id);await expect(page.getByRole('heading',{name:'Saved execution',exact:true})).toBeVisible();return id}
     |                                                                                                                                                                                  ^ Error: locator.fill: Test timeout of 180000ms exceeded.
  27 |  try{
  28 |   await page.goto(origin);
  29 |   if(phase?.startsWith('restore')){
  30 |    const state=JSON.parse(fs.readFileSync(statePath,'utf8'));
  31 |    await expect.poll(async()=>(await read('/status')).setup_state).toBe('ready');
  32 |    await page.goto(origin+'/?run='+state.run+'#Playground');await expect(page.getByRole('heading',{name:'Saved execution',exact:true})).toBeVisible();expect(await read('/queries/'+state.run)).toEqual(state.savedRun);await shot('08-restored-original-query');
  33 |    await page.goto(origin+'/?report='+state.report+'#Impact');await expect(page.getByText('Committed results: 1 / 1',{exact:true})).toBeVisible();expect(await read('/reports/'+state.report)).toEqual(state.savedReport);expect((await read('/documents')).items[0].current_version).toBe('v2');expect((await read('/jobs')).items.length).toBe(state.jobs);await shot('09-restored-report-no-replay');
  34 |   }else{
  35 |    await page.getByRole('button',{name:'Setup',exact:true}).click();await page.getByLabel('Model ID',{exact:true}).fill('test/model');await page.getByLabel('API key',{exact:true}).fill('fixture-not-real-key');await page.getByLabel('Embedding model',{exact:true}).fill('test/model');await page.getByLabel('Revision',{exact:true}).fill('fixed');await page.getByLabel('Dimension',{exact:true}).fill('2');await page.getByRole('button',{name:'Save candidate'}).click();await expect(page.getByText('Candidate saved',{exact:true})).toBeVisible();await page.getByLabel('Allow a small provider request (may incur cost)').check();await page.getByRole('button',{name:'Test provider',exact:true}).click();await expect(page.getByText('Provider test passed for this candidate.',{exact:true})).toBeVisible();await page.getByRole('button',{name:'Initialize workspace',exact:true}).click();await expect(page.locator('header .badge').filter({hasText:'ready'})).toBeVisible({timeout:60000});await shot('01-fresh-setup');
  36 |    await importVersion('v1','Annual leave entitlement is 10 days.',true);await activate('v1');await shot('02-pdf-v1-current');
  37 |    const run=await query();const savedRun=await read('/queries/'+run);expect(savedRun.result.chunks[0].text).toContain('10 days');const before=savedRun.snapshot_id;
  38 |    await page.getByRole('button',{name:'leave · v1 · input 0',exact:true}).click();await expect(page.getByText(/leave-v1.pdf · Page 1/)).toBeVisible();await shot('03-graph-answer-verified-pdf');
  39 |    await page.getByRole('button',{name:'Add this question to an Impact draft',exact:true}).click();await page.getByLabel('Question set ID',{exact:true}).fill('leave-checks');await page.getByLabel('Question set name',{exact:true}).fill('Annual leave policy');await submit('/question-sets',page.getByRole('button',{name:'Create question set',exact:true}));await expect(page.getByText(/Editing loaded revision 1/)).toBeVisible();await shot('04-manual-question-registration');
  40 |    await importVersion('v2','Annual leave entitlement is 15 days.');expect((await read('/documents')).items[0].current_version).toBe('v1');await shot('05-v2-ready-keeps-v1');await activate('v2');
  41 |    const current=await query('','vector',false);const currentRun=await read('/queries/'+current);expect(currentRun.result.chunks[0].text).toContain('15 days');const after=currentRun.snapshot_id;
  42 |    const historical=await query(before,'graph',false);expect((await read('/queries/'+historical)).result.chunks[0].text).toContain('10 days');await shot('06-historical-query-after-v2');
  43 |    await page.getByRole('button',{name:'Impact',exact:true}).click();await page.getByLabel('Load question set').selectOption('leave-checks');await expect(page.getByText(/Editing loaded revision 1/)).toBeVisible();await page.getByLabel('Before snapshot').selectOption(before);await page.getByLabel('After snapshot').selectOption(after);await page.getByLabel('Allow report queries and comparisons (may incur cost)').check();await submit('/reports',page.getByRole('button',{name:'Run impact report',exact:true}));await expect(page.getByText('Committed results: 1 / 1',{exact:true})).toBeVisible();const report=new URL(page.url()).searchParams.get('report')!;const savedReport=await read('/reports/'+report);expect(savedReport.state).toBe('complete');expect(savedReport.items[0].before.chunks[0].text).toContain('10 days');expect(savedReport.items[0].after.chunks[0].text).toContain('15 days');expect(savedReport.items[0].evidence_changed).toBe(true);await shot('07-impact-10-to-15-days');expect(await read('/queries/'+run)).toEqual(savedRun);
  44 |    const jobs=(await read('/jobs')).items.length;await page.reload();await expect(page.getByText('Committed results: 1 / 1',{exact:true})).toBeVisible();expect((await read('/jobs')).items.length).toBe(jobs);fs.writeFileSync(statePath,JSON.stringify({before,after,run,report,savedRun,savedReport,jobs},null,2));
  45 |   }
  46 |   expect(errors).toEqual([]);console.log('PASS '+phase+': installed Studio/SDK + real Neo4j/APOC/GDS; deterministic model doubles, zero paid calls');
  47 |  }finally{console.log('Runner retains trace and video for '+phase)}
  48 | });
  49 | 
```
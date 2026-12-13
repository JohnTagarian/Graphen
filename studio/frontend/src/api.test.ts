import {afterEach,beforeEach,it,expect,vi} from 'vitest';
beforeEach(()=>{sessionStorage.clear();vi.resetModules()});afterEach(()=>vi.unstubAllGlobals());
const json=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});
it('shares one in-flight session bootstrap for concurrent reads',async()=>{
 let boot=0;vi.stubGlobal('fetch',vi.fn(async(url:string)=>{if(url.endsWith('/session')){boot++;await new Promise(r=>setTimeout(r,5));return json({csrf_token:'token'})}return json({})}));
 const {api}=await import('./api');await Promise.all([api.request('/status'),api.request('/jobs')]);expect(boot).toBe(1);
});
it('refreshes stale cross-tab CSRF once and retries with the same job key',async()=>{
 let boot=0;const keys:string[]=[];vi.stubGlobal('fetch',vi.fn(async(url:string,init:RequestInit={})=>{if(url.endsWith('/session'))return json({csrf_token:++boot===1?'old-token':'current-token'});keys.push(new Headers(init.headers).get('Idempotency-Key')!);return new Headers(init.headers).get('X-CSRF-Token')==='current-token'?json({job_id:'accepted'}):json({error:{code:'CSRF_REJECTED',message:'stale'}},403)}));
 const {submit}=await import('./api');await expect(submit('/queries',{question:'one'})).resolves.toEqual({job_id:'accepted'});expect(keys).toHaveLength(2);expect(keys[0]).toBe(keys[1]);expect(boot).toBe(2);
});
it('blocks changed input after a lost response until the accepted original job is resolved',async()=>{
 let posts=0;let key='';vi.stubGlobal('fetch',vi.fn(async(url:string,init:RequestInit={})=>{if(url.endsWith('/session'))return json({csrf_token:'token'});if(url.includes('/submissions/'))return json({job_id:'original',state:'completed',poll_url:'/api/v1/jobs/original'});posts++;key=new Headers(init.headers).get('Idempotency-Key')!;throw new TypeError('response lost after accept')}));
 const client=await import('./api');await expect(client.submit('/queries',{question:'original'})).rejects.toThrow();await expect(client.submit('/queries',{question:'changed'})).rejects.toThrow(/previous|pending|unconfirmed/i);expect(posts).toBe(1);
 expect(typeof (client as any).resolvePendingSubmission).toBe('function');const resolved=await (client as any).resolvePendingSubmission('/queries');expect(resolved.job_id).toBe('original');expect(key).toBeTruthy();expect(sessionStorage.getItem('pending:/queries')).toBeNull();
});
it('clears a definitively rejected request so corrected input can use a fresh key',async()=>{
 const keys:string[]=[];vi.stubGlobal('fetch',vi.fn(async(url:string,init:RequestInit={})=>{if(url.endsWith('/session'))return json({csrf_token:'token'});keys.push(new Headers(init.headers).get('Idempotency-Key')!);return keys.length===1?json({error:{code:'VALIDATION_ERROR',message:'bad'}},422):json({job_id:'new'})}));
 const {submit}=await import('./api');await expect(submit('/queries',{question:''})).rejects.toThrow();await submit('/queries',{question:'corrected'});expect(keys[0]).not.toBe(keys[1]);
});
it('resolves an empty 204 response without parsing JSON and sends the CSRF token on DELETE',async()=>{
 const seen:RequestInit[]=[];vi.stubGlobal('fetch',vi.fn(async(url:string,init:RequestInit={})=>{if(url.endsWith('/session'))return json({csrf_token:'token'});seen.push(init);return new Response(null,{status:204})}));
 const {api}=await import('./api');await expect(api.request('/queries/run-1',{method:'DELETE'})).resolves.toBeUndefined();
 expect(new Headers(seen[0].headers).get('X-CSRF-Token')).toBe('token');
});

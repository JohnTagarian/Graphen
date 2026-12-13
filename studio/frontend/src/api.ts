export class ApiError extends Error {
  constructor(public code:string,message:string,public status:number){super(message)}
}
let csrf:string|undefined;
let sessionPromise:Promise<void>|undefined;
async function session(){
  if(sessionPromise)return sessionPromise;
  sessionPromise=(async()=>{
    const response=await fetch('/api/v1/session',{credentials:'same-origin'});
    if(!response.ok)throw new Error('Unable to start local session');
    csrf=(await response.json()).csrf_token;
  })();
  try{await sessionPromise}finally{sessionPromise=undefined}
}
async function responseFor(path:string,options:RequestInit={},refresh=true):Promise<Response>{
  if(!csrf)await session();
  const headers=new Headers(options.headers);
  if(options.body&&!(options.body instanceof FormData))headers.set('Content-Type','application/json');
  if(options.method&&!['GET','HEAD'].includes(options.method.toUpperCase()))headers.set('X-CSRF-Token',csrf!);
  const response=await fetch('/api/v1'+path,{...options,headers,credentials:'same-origin'});
  if(refresh&&(response.status===401||response.status===403)){
    const body=await response.clone().json().catch(()=>null);
    if(['CSRF_REJECTED','SESSION_REQUIRED'].includes(body?.error?.code)){
      await session();return responseFor(path,options,false);
    }
  }
  return response;
}
async function checked(response:Response):Promise<Response>{
  if(!response.ok){
    const body=await response.json().catch(()=>null);
    throw new ApiError(body?.error?.code??'HTTP_ERROR',body?.error?.message??'Request unavailable',response.status);
  }
  return response;
}
export const api={
  async request<T>(path:string,options:RequestInit={}):Promise<T>{
    const response=await checked(await responseFor(path,options));
    // 204 No Content (e.g. DELETE /queries/{id}) has no JSON body.
    return (response.status===204?undefined:await response.json()) as T;
  },
  async download(path:string,filename:string,options:RequestInit={}):Promise<void>{
    const response=await checked(await responseFor(path,options));
    const url=URL.createObjectURL(await response.blob());const anchor=document.createElement('a');
    anchor.href=url;anchor.download=filename;anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  },
};
export type Job={id:string,kind:string,state:string,stage:string,report_id?:string,result_ref?:{kind:string,id:string},error?:{message:string}};
export type Submission={action:string,key:string,path?:string,method?:'POST'|'PUT',body?:unknown};
export type JobRef={job_id:string,state:string,poll_url:string};
const pendingEvent='graphen:pending-changed';
function changed(){window.dispatchEvent(new Event(pendingEvent))}
function readPending(action:string):Submission|undefined{
  const stored=sessionStorage.getItem('pending:'+action);if(!stored)return;
  try{const value=JSON.parse(stored);if(value&&typeof value.key==='string')return {...value,action}}catch{/* older key-only record */}
  return {action,key:stored};
}
export function pendingSubmissions():Submission[]{
  return Object.keys(sessionStorage).filter(k=>k.startsWith('pending:')).map(k=>readPending(k.slice(8))!).filter(Boolean);
}
export function onPendingChange(listener:()=>void){window.addEventListener(pendingEvent,listener);return()=>window.removeEventListener(pendingEvent,listener)}
function clearPending(action:string){sessionStorage.removeItem('pending:'+action);changed()}
function canonical(value:unknown):string{
  if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
  if(value&&typeof value==='object')return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical((value as Record<string,unknown>)[k])).join(',')+'}';
  return JSON.stringify(value)??'null';
}
async function send<T>(record:Submission):Promise<T>{
  try{
    const result=await api.request<T>(record.path!,{method:record.method,headers:{'Idempotency-Key':record.key},body:JSON.stringify(record.body)});
    clearPending(record.action);return result;
  }catch(error){
    // A security/validation rejection precedes enqueue. Transport/5xx and key conflicts remain ambiguous.
    if(error instanceof ApiError&&error.status>=400&&error.status<500&&error.code!=='IDEMPOTENCY_CONFLICT')clearPending(record.action);
    else changed();
    throw error;
  }
}
export async function submit<T>(path:string,body:unknown,action=path,method:'POST'|'PUT'='POST'):Promise<T>{
  let record=readPending(action);
  if(record&&(record.path!==path||record.method!==method||canonical(record.body)!==canonical(body))){
    changed();throw new Error('Resolve the previous unconfirmed request before submitting changed input. Use Unconfirmed requests above.');
  }
  if(!record){record={action,key:crypto.randomUUID(),path,method,body};sessionStorage.setItem('pending:'+action,JSON.stringify(record))}
  return send<T>(record);
}
export async function resolvePendingSubmission(action:string):Promise<JobRef>{
  const record=readPending(action);if(!record)throw new Error('No unconfirmed request');
  const result=await api.request<JobRef>('/submissions/'+encodeURIComponent(record.key));
  clearPending(action);return result;
}
export async function retryPendingSubmission(action:string):Promise<JobRef>{
  const record=readPending(action);if(!record?.path||!record.method)throw new Error('Original request is unavailable; check Activity before clearing this older browser session.');
  return send<JobRef>(record);
}

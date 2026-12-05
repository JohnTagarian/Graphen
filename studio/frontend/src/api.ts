export class ApiError extends Error {constructor(public code:string,message:string,public status:number){super(message)}}
let csrf:string|undefined;
async function session(){const response=await fetch('/api/v1/session',{credentials:'same-origin'});if(!response.ok)throw new Error('Unable to start local session');csrf=(await response.json()).csrf_token;}
export const api={async request<T>(path:string,options:RequestInit={}):Promise<T>{
 if(!csrf)await session();
 const headers=new Headers(options.headers);
 if(options.body && !(options.body instanceof FormData))headers.set('Content-Type','application/json');
 if(options.method && !['GET','HEAD'].includes(options.method.toUpperCase()))headers.set('X-CSRF-Token',csrf!);
 const response=await fetch('/api/v1'+path,{...options,headers,credentials:'same-origin'});
 if(!response.ok){const body=await response.json();throw new ApiError(body.error?.code??'HTTP_ERROR',body.error?.message??'Request unavailable',response.status)}
 return response.json() as Promise<T>;
},async download(path:string,filename:string,options:RequestInit={}):Promise<void>{
 if(!csrf)await session();
 const headers=new Headers(options.headers);
 if(options.method&&options.method!=='GET')headers.set('X-CSRF-Token',csrf!);
 const response=await fetch('/api/v1'+path,{...options,headers,credentials:'same-origin'});
 if(!response.ok){const body=await response.json();throw new ApiError(body.error?.code??'HTTP_ERROR',body.error?.message??'Download unavailable',response.status)}
 const url=URL.createObjectURL(await response.blob());const anchor=document.createElement('a');anchor.href=url;anchor.download=filename;anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}};
export type Job={id:string,kind:string,state:string,stage:string,report_id?:string,result_ref?:{kind:string,id:string},error?:{message:string}};
export function submissionKey(action:string):string{let key=sessionStorage.getItem('pending:'+action);if(!key){key=crypto.randomUUID();sessionStorage.setItem('pending:'+action,key)}return key}
export async function submit<T>(path:string,body:unknown,action=path,method:'POST'|'PUT'='POST'):Promise<T>{const key=submissionKey(action);const result=await api.request<T>(path,{method,headers:{'Idempotency-Key':key},body:JSON.stringify(body)});sessionStorage.removeItem('pending:'+action);return result}

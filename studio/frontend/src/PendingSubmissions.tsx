import {useEffect,useState} from 'react';
import {pendingSubmissions,onPendingChange,resolvePendingSubmission,retryPendingSubmission,type JobRef} from './api';
export function PendingSubmissions(){
  const [pending,setPending]=useState(pendingSubmissions),[accepted,setAccepted]=useState<JobRef>(),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  useEffect(()=>onPendingChange(()=>setPending(pendingSubmissions())),[]);
  async function resolve(action:string,retry=false){
    setBusy(true);setError('');try{setAccepted(await (retry?retryPendingSubmission(action):resolvePendingSubmission(action)))}
    catch(e){setError(String(e)+(retry?'':' No accepted job was found. You may explicitly retry the original request; no new work was started by this check.'))}
    finally{setBusy(false)}
  }
  if(!pending.length&&!accepted)return null;
  return <section className="panel"><h2>Unconfirmed requests</h2><p>A response may have been lost after the server accepted work. Check it before starting a changed request.</p>{pending.map(p=><article key={p.action}><strong>{p.path?.includes('queries')?'Question':p.path?.includes('imports')?'Document import':'Workspace operation'}</strong><details><summary>Original request details</summary><pre>{JSON.stringify(p.body??'Original request unavailable in this older session',null,2)}</pre></details><button disabled={busy} onClick={()=>void resolve(p.action)}>Check accepted job</button>{p.path&&<button disabled={busy} onClick={()=>void resolve(p.action,true)}>Retry original request (may incur cost)</button>}</article>)}{error&&<p role="alert">{error}</p>}{accepted&&<p>Previous request resolved. <a href={'?job='+encodeURIComponent(accepted.job_id)+'#Activity'}>Open accepted job</a>. A changed form requires a separate explicit submission.</p>}</section>
}

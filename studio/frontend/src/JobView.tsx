import {useEffect,useState} from 'react';
import {api,type Job} from './api';
export function JobView({jobId,onUpdate}:{jobId:string,onUpdate?:(job:Job)=>void}){
 const [job,setJob]=useState<Job>();const [error,setError]=useState('');
 useEffect(()=>{let cancelled=false;let timer:ReturnType<typeof setTimeout>|undefined;
 async function refresh(){try{const value=await api.request<Job>('/jobs/'+encodeURIComponent(jobId));if(cancelled)return;setJob(value);setError('');onUpdate?.(value);if(['queued','running'].includes(value.state))timer=setTimeout(()=>{if(document.visibilityState==='visible')void refresh();else timer=setTimeout(()=>void refresh(),2000)},2000)}catch(e){if(!cancelled){setError(String(e));timer=setTimeout(()=>void refresh(),2000)}}}
 const focus=()=>{if(timer)clearTimeout(timer);void refresh()};void refresh();window.addEventListener('focus',focus);window.addEventListener('online',focus);
 return()=>{cancelled=true;if(timer)clearTimeout(timer);window.removeEventListener('focus',focus);window.removeEventListener('online',focus)};
 },[jobId]);
 return <section className="job" aria-label="Job status"><span className="eyebrow">EXECUTION</span><code>{jobId}</code>{job?<><strong>{job.state}</strong><span>{job.stage}</span>{job.error&&<p role="alert">{job.error.message}</p>}</>:<p>Loading saved job…</p>}{error&&<p role="alert">{error}</p>}</section>
}

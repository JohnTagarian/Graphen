import {useEffect, useRef, useState} from 'react';
import {api} from '../../api';
import './inspector.css';

type Doc = {document_id:string, current_version:string|null};
type Version = {version:string, status:string};
type Evidence = {evidence_quote?:string, evidence_start?:number, evidence_end?:number};
type Entity = Evidence & {name:string, type:string};
type Assertion = Evidence & {head:string, relation:string, tail:string, relation_description?:string};
type Chunk = {chunk_id:string, input_index:number, text:string, entities:Entity[], assertions:Assertion[]};
type Page = {items:Chunk[], total:number};
const pageSize = 10;

function useRead<T>(path:string):{data?:T,error?:string} {
  const [result,setResult] = useState<{path:string,data?:T,error?:string}>();
  useEffect(()=>{
    let active = true;
    api.request<T>(path).then(data=>{
      if (active) setResult({path,data});
    }).catch(error=>{
      if (active) setResult({path,error:String(error)});
    });
    return ()=>{active=false};
  },[path]);
  return result?.path===path ? result : {};
}

function Catalog<T>({path,label,selected,options,onChange,onLoaded}:{
  path:string, label:string, selected:string, options:(items:T[])=>[string,string][], onChange:(value:string,items:T[])=>void, onLoaded?:(items:T[])=>void
}) {
  const [offset,setOffset] = useState(0);
  const {data,error} = useRead<{items:T[]}>(path+'limit=50&offset='+offset);
  useEffect(()=>{if (data) onLoaded?.(data.items)},[data,onLoaded]);
  const entries = options(data?.items??[]);
  const value = selected || entries[0]?.[0] || '';
  useEffect(()=>{
    if (!selected && value) onChange(value,data?.items??[]);
  },[selected,value,onChange,data]);
  return <div>
    <label>{label}
      <select value={value} onChange={e=>onChange(e.target.value,data?.items??[])} disabled={!entries.length}>
        {!entries.some(([id])=>id===value) && <option value={value}>{value || (data?'None available':'Loading…')}</option>}
        {entries.map(([id,name])=><option key={id} value={id}>{name}</option>)}
      </select>
    </label>
    {error && <p role="alert">{error}</p>}
    {(offset>0 || data?.items.length===50) && <div className="inspect-pager">
      <button disabled={!offset} onClick={()=>setOffset(offset-50)}>Previous {label.toLowerCase()}s</button>
      <button disabled={data?.items.length!==50} onClick={()=>setOffset(offset+50)}>Next {label.toLowerCase()}s</button>
    </div>}
  </div>;
}

export function Inspector() {
  const params = new URLSearchParams(location.hash.split('?')[1]);
  const [doc,setDoc] = useState(params.get('document_id') || '');
  const [version,setVersion] = useState(doc && params.get('version') || '');
  const index = params.get('index') || '0';
  const invalid = !/^\d+$/.test(index) || !Number.isSafeInteger(Number(index));
  const [jump,setJump] = useState<number|null>(version && invalid ? null : version ? Number(index) : 0);
  const [documents,setDocuments] = useState<Doc[]>([]);
  const current = documents.find(d=>d.document_id===doc)?.current_version;
  return <section className="inspector" aria-label="Document inspector">
    <div className="inspect-selectors">
      <Catalog<Doc> path="/documents?" label="Document" selected={doc} onLoaded={setDocuments}
        options={items=>items.map(d=>[d.document_id,d.document_id])}
        onChange={(id,items)=>{setDoc(id);setVersion(items.find(d=>d.document_id===id)?.current_version || '');setJump(0)}}/>
      {doc && <Catalog<Version> key={doc} path={'/document-versions?'+new URLSearchParams({document_id:doc})+'&'}
        label="Version" selected={version}
        options={items=>items.filter(v=>v.status==='ready').sort((a,b)=>Number(b.version===current)-Number(a.version===current))
          .map(v=>[v.version,v.version===current?v.version+' (current)':v.version])}
        onChange={id=>{setVersion(id);setJump(0)}}/>}
    </div>
    {!doc ? <p>Choose an imported document to inspect its chunks.</p> :
      !version ? <p>Choose a ready version to view its source.</p> :
      jump===null ? <p role="alert">Invalid chunk index. <button onClick={()=>setJump(0)}>Open first chunk</button></p> :
      <Chunks key={JSON.stringify([doc,version])} document_id={doc} version={version} index={jump}/>}
  </section>;
}

function Chunks({document_id,version,index}:{document_id:string,version:string,index:number}) {
  const [selected,setSelected] = useState(index);
  const offset = selected - selected%pageSize;
  const {data,error} = useRead<Page>('/documents/inspect?'+new URLSearchParams({
    document_id,version,limit:String(pageSize),offset:String(offset)
  }));
  const focusNext = useRef(false);
  const activeButton = useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    if (data && focusNext.current) {
      activeButton.current?.focus();
      focusNext.current=false;
    }
  },[data]);
  function pageTo(index:number) {
    focusNext.current=true;
    setSelected(index);
  }
  if (error) return <p role="alert">{error}</p>;
  if (!data) return <p role="status">Loading source…</p>;
  if (!data.total) return <p>No chunks in this version.</p>;
  const chunk = data.items.find(item=>item.input_index===selected);
  return <div className="inspect-workspace">
    <section className="inspect-index">
      <h2>Chunks <small>{data.total}</small></h2>
      {data.items.map(item=><button key={item.input_index} ref={item===chunk?activeButton:null} aria-current={item===chunk?'true':undefined}
        onClick={()=>setSelected(item.input_index)}>
        Chunk {item.input_index+1}<span>{item.text.slice(0,100)}</span>
      </button>)}
      <div className="inspect-pager">
        <button aria-label="Previous chunks" disabled={!offset} onClick={()=>pageTo(Math.max(0,offset-pageSize))}>Previous</button>
        <button aria-label="Next chunks" disabled={offset+pageSize>=data.total} onClick={()=>pageTo(offset+pageSize)}>Next</button>
      </div>
    </section>
    {chunk ? <Source key={selected} chunk={chunk}/> :
      <p role="alert">Chunk unavailable. <button onClick={()=>setSelected(0)}>Open first chunk</button></p>}
  </div>;
}

// Stored offsets count Unicode code points. Never guess between identical quotes.
function passage(text:string, fact?:Evidence) {
  const quote = fact?.evidence_quote;
  if (!quote) return text;
  const start = fact.evidence_start, end = fact.evidence_end;
  const chars = Array.from(text);
  if (start!=null && end!=null && start>=0 && end<=chars.length && chars.slice(start,end).join('')===quote)
    return <>{chars.slice(0,start).join('')}<mark>{quote}</mark>{chars.slice(end).join('')}</>;
  const i = text.indexOf(quote);
  if (i<0 || i!==text.lastIndexOf(quote)) return text;
  return <>{text.slice(0,i)}<mark>{quote}</mark>{text.slice(i+quote.length)}</>;
}

function Source({chunk}:{chunk:Chunk}) {
  const [fact,setFact] = useState<Evidence|undefined>(chunk.assertions[0]??chunk.entities[0]);
  const source = useRef<HTMLParagraphElement>(null);
  useEffect(()=>{
    const box = source.current;
    const mark = box?.querySelector('mark');
    if (box && mark) box.scrollTop = Math.max(0,mark.offsetTop-box.clientHeight/2);
  },[fact]);
  return <article className="inspect-source" aria-label="Source and evidence">
    <h2 aria-live="polite">Chunk {chunk.input_index+1}</h2>
    <code>{chunk.chunk_id}</code>
    <p className="inspect-text" ref={source} tabIndex={0}>{passage(chunk.text,fact)}</p>
    <div className="inspect-facts">
      <h3>Entities <small>{chunk.entities.length}</small></h3>
      {chunk.entities.map((e,i)=><button key={i} aria-pressed={fact===e} onClick={()=>setFact(e)}>
        {e.name} <small>{e.type}</small>
      </button>)}
    </div>
    <div className="inspect-facts">
      <h3>Assertions <small>{chunk.assertions.length}</small></h3>
      {chunk.assertions.map((a,i)=><button key={i} aria-pressed={fact===a} onClick={()=>setFact(a)}>
        {a.head} <strong>{a.relation}</strong> {a.tail}
        {a.relation_description && <span>{a.relation_description}</span>}
      </button>)}
    </div>
    {fact && <div className="inspect-quote"><h3>Evidence quote</h3>
      {fact.evidence_quote || 'No quote recorded.'}
    </div>}
  </article>;
}

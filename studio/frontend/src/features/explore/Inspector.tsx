/* Document Inspector: a three-pane workbench. Left: document/version picker and chunk list.
   Centre: the chunk text with its neighbours as context. Right: the chunk's extracted facts as a table,
   with entity chips that open Graph Explorer. Deep link: #Inspector?document_id=…&version=…&index=… */
import {useEffect, useRef, useState, type ReactNode} from 'react';
import {api} from '../../api';
import {EmptyState, formatNumber} from '../../ui';
import {explorerHref} from './graphModel';
import './inspector.css';

type Doc = {document_id:string, current_version:string|null, title?:string|null};
type Version = {version:string, status:string};
type Evidence = {evidence_quote?:string, evidence_start?:number, evidence_end?:number};
type Entity = Evidence & {name:string, type:string};
type Assertion = Evidence & {head:string, relation:string, tail:string, relation_description?:string};
type Chunk = {chunk_id:string, input_index:number, text:string, entities:Entity[], assertions:Assertion[]};
type Page = {items:Chunk[], total:number};
const pageSize = 10;
const CONTEXT = 240;

function useRead<T>(path:string):{data?:T,error?:string} {
  const [result,setResult] = useState<{path:string,data?:T,error?:string}>();
  useEffect(()=>{
    let active = true;
    api.request<T>(path).then(data=>{
      if (active) setResult({path,data});
    }).catch(error=>{
      if (active) setResult({path,error:error instanceof Error ? error.message : String(error)});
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
  return <div className="insp-catalog">
    <label>{label}
      <select value={value} onChange={e=>onChange(e.target.value,data?.items??[])} disabled={!entries.length}>
        {!entries.some(([id])=>id===value) && <option value={value}>{value || (data?'None available':'Loading…')}</option>}
        {entries.map(([id,name])=><option key={id} value={id}>{name}</option>)}
      </select>
    </label>
    {error && <p role="alert" className="small">{error}</p>}
    {(offset>0 || data?.items.length===50) && <div className="insp-pager">
      <button type="button" className="sm" disabled={!offset} onClick={()=>setOffset(offset-50)}>Previous {label.toLowerCase()}s</button>
      <button type="button" className="sm" disabled={data?.items.length!==50} onClick={()=>setOffset(offset+50)}>Next {label.toLowerCase()}s</button>
    </div>}
  </div>;
}

/** Workbench frame shared by every state of the inspector. */
function Frame({pickers, list, children, facts}:{pickers:ReactNode, list?:ReactNode, children:ReactNode, facts?:ReactNode}) {
  return <div className="workbench insp">
    <div className="split insp-split">
      <aside className="pane rail insp-rail" aria-labelledby="insp-source-title">
        <div className="pane-header"><h2 id="insp-source-title">Source</h2></div>
        <div className="insp-pickers">{pickers}</div>
        {list}
      </aside>
      <section className="pane insp-main" aria-label="Chunk text">{children}</section>
      {facts}
    </div>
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
  const pickers = <>
    <Catalog<Doc> path="/documents?" label="Document" selected={doc} onLoaded={setDocuments}
      options={items=>items.map(d=>[d.document_id,d.title ? `${d.title} (${d.document_id})` : d.document_id])}
      onChange={(id,items)=>{setDoc(id);setVersion(items.find(d=>d.document_id===id)?.current_version || '');setJump(0)}}/>
    {doc && <Catalog<Version> key={doc} path={'/document-versions?'+new URLSearchParams({document_id:doc})+'&'}
      label="Version" selected={version}
      options={items=>items.filter(v=>v.status==='ready').sort((a,b)=>Number(b.version===current)-Number(a.version===current))
        .map(v=>[v.version,v.version===current?v.version+' (current)':v.version])}
      onChange={id=>{setVersion(id);setJump(0)}}/>}
  </>;
  if (!doc) return <Frame pickers={pickers}><EmptyState title="Choose a document">Choose an imported document to inspect its chunks.</EmptyState></Frame>;
  if (!version) return <Frame pickers={pickers}><EmptyState title="Choose a version">Choose a ready version to view its source.</EmptyState></Frame>;
  if (jump===null) return <Frame pickers={pickers}><div className="empty">
    <p role="alert">Invalid chunk index.</p>
    <button type="button" onClick={()=>setJump(0)}>Open first chunk</button>
  </div></Frame>;
  return <Chunks key={JSON.stringify([doc,version])} document_id={doc} version={version} index={jump} pickers={pickers}/>;
}

function Chunks({document_id,version,index,pickers}:{document_id:string,version:string,index:number,pickers:ReactNode}) {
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
  if (error) return <Frame pickers={pickers}><div className="empty"><p role="alert">{error}</p></div></Frame>;
  if (!data) return <Frame pickers={pickers}><p className="empty" role="status">Loading source…</p></Frame>;
  if (!data.total) return <Frame pickers={pickers}><EmptyState title="No chunks in this version."/></Frame>;
  const chunk = data.items.find(item=>item.input_index===selected);
  const list = <nav className="insp-chunks" aria-label="Chunks">
    <div className="insp-chunks-header"><h3>Chunks</h3><span className="muted small">{formatNumber(data.total)}</span></div>
    <ul className="list">{data.items.map(item=><li key={item.input_index}>
      <button type="button" className="list-item" ref={item===chunk?activeButton:null} aria-current={item===chunk?'true':undefined}
        onClick={()=>setSelected(item.input_index)}>
        <span className="title">Chunk {item.input_index+1}</span><span className="meta insp-preview">{item.text.slice(0,100)}</span>
      </button>
    </li>)}</ul>
    <div className="insp-pager">
      <button type="button" className="sm" aria-label="Previous chunks" disabled={!offset} onClick={()=>pageTo(Math.max(0,offset-pageSize))}>Previous</button>
      <span className="muted small">{offset+1}–{offset+data.items.length} of {formatNumber(data.total)}</span>
      <button type="button" className="sm" aria-label="Next chunks" disabled={offset+pageSize>=data.total} onClick={()=>pageTo(offset+pageSize)}>Next</button>
    </div>
  </nav>;
  if (!chunk) return <Frame pickers={pickers} list={list}><div className="empty">
    <p role="alert">Chunk unavailable.</p>
    <button type="button" onClick={()=>setSelected(0)}>Open first chunk</button>
  </div></Frame>;
  const before = data.items.find(item=>item.input_index===selected-1);
  const after = data.items.find(item=>item.input_index===selected+1);
  return <Source key={selected} chunk={chunk} before={before} after={after} document_id={document_id} version={version} pickers={pickers} list={list}/>;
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

function Source({chunk,before,after,document_id,version,pickers,list}:{
  chunk:Chunk, before?:Chunk, after?:Chunk, document_id:string, version:string, pickers:ReactNode, list:ReactNode
}) {
  const [fact,setFact] = useState<Evidence|undefined>(chunk.assertions[0]??chunk.entities[0]);
  const source = useRef<HTMLParagraphElement>(null);
  useEffect(()=>{
    const mark = source.current?.querySelector('mark');
    const reduced = typeof matchMedia==='function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    mark?.scrollIntoView?.({block:'center',behavior:reduced?'auto':'smooth'});
  },[fact]);
  const facts = <aside className="pane insp-facts" aria-labelledby="insp-facts-title">
    <div className="pane-header"><h2 id="insp-facts-title">Extracted facts</h2></div>
    <div className="pane-body stack">
      <section aria-labelledby="insp-entities-title">
        <div className="section-header"><h3 id="insp-entities-title">Entities</h3><span className="muted small">{chunk.entities.length}</span></div>
        {chunk.entities.length ? <ul className="insp-chips">{chunk.entities.map((e,i)=><li key={i}>
          <button type="button" className="sm insp-chip" aria-pressed={fact===e} onClick={()=>setFact(e)}>
            {e.name} <span className="muted">{e.type}</span>
          </button>
          <a className="action sm ghost icon-btn" href={explorerHref(e)} aria-label={`Show ${e.name} in Graph Explorer`} title="Show in Graph Explorer">
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.2 10.9l7.6-3.8M8.2 13.1l7.6 3.8"/></svg>
          </a>
        </li>)}</ul> : <p className="muted">No entities extracted from this chunk.</p>}
      </section>
      <section aria-labelledby="insp-assertions-title">
        <div className="section-header"><h3 id="insp-assertions-title">Assertions</h3><span className="muted small">{chunk.assertions.length}</span></div>
        {chunk.assertions.length ? <div className="table-scroll">
          <table>
            <thead><tr><th scope="col">Head</th><th scope="col">Relation</th><th scope="col">Tail</th></tr></thead>
            <tbody>{chunk.assertions.map((a,i)=><tr key={i} className={fact===a?'selected':undefined}>
              <td>{a.head}</td>
              <td><button type="button" className="ghost sm insp-relation" aria-pressed={fact===a} title={a.relation_description}
                aria-label={`Show evidence: ${a.head} ${a.relation} ${a.tail}`} onClick={()=>setFact(a)}>{a.relation}</button>
                {a.relation_description && <span className="cell-sub">{a.relation_description}</span>}</td>
              <td>{a.tail}</td>
            </tr>)}</tbody>
          </table>
        </div> : <p className="muted">No assertions extracted from this chunk.</p>}
      </section>
      {fact && <section className="insp-quote" aria-labelledby="insp-quote-title">
        <h3 id="insp-quote-title">Evidence quote</h3>
        {fact.evidence_quote ? <blockquote>{fact.evidence_quote}</blockquote> : <p className="muted">No quote recorded.</p>}
      </section>}
    </div>
  </aside>;
  return <Frame pickers={pickers} list={list} facts={facts}>
    <div className="pane-header insp-reader-header">
      <h2 aria-live="polite">Chunk {chunk.input_index+1}</h2>
      <span className="spacer"/>
      <span className="muted small truncate" title={`${document_id} · ${version}`}>{document_id} · {version}</span>
    </div>
    <div className="pane-body insp-reader">
      <code className="insp-chunk-id">{chunk.chunk_id}</code>
      {before && <div className="insp-context">
        <span className="eyebrow">End of chunk {before.input_index+1}</span>
        <div>…{Array.from(before.text).slice(-CONTEXT).join('')}</div>
      </div>}
      <p className="insp-text" ref={source}>{passage(chunk.text,fact)}</p>
      {after && <div className="insp-context">
        <span className="eyebrow">Start of chunk {after.input_index+1}</span>
        <div>{Array.from(after.text).slice(0,CONTEXT).join('')}…</div>
      </div>}
    </div>
  </Frame>;
}

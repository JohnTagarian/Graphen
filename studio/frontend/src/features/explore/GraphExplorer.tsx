import {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {api} from '../../api';
import './graph.css';

type Count = {name:string, count:number};
type Stats = {
  documents:number, chunks:number, occurrences:number, entities:number, assertions:number,
  entity_types:Count[], relations:Count[]
};
type Entity = {name:string, type:string};
type Edge = {
  head:string, head_type:string, relation:string, tail:string, tail_type:string,
  evidence_quote:string, document_id:string, version:string, input_index:number
};
type Graph = {items:Entity[], total:number, focus:Entity|null, edges:Edge[], edge_total:number};
type Selection = {q:string, entity_type:string, relation:string, offset:number, focus?:Entity};
const initial:Selection = {q:'',entity_type:'',relation:'',offset:0};
const pageSize = 20;

function useRead<T>(path:string) {
  const [attempt,retry] = useState(0);
  const [result,setResult] = useState<{path:string,attempt:number,data?:T,error?:string}>();
  useEffect(()=>{
    const controller = new AbortController();
    const {signal} = controller;
    api.request<T>(path,{signal}).then(data=>{
      if (!signal.aborted) setResult({path,attempt,data});
    }).catch(error=>{
      if (!signal.aborted) setResult({path,attempt,error:String(error)});
    });
    return ()=>controller.abort();
  },[path,attempt]);
  const current = result?.path===path && result.attempt===attempt ? result : undefined;
  const status = current?.error
    ? <div role="alert">{current.error} <button onClick={()=>retry(attempt+1)}>Retry</button></div>
    : !current && <span role="status">Loading…</span>;
  return {data:current?.data,status};
}

export function GraphExplorer() {
  const [snapshot,setSnapshot] = useState('');
  const [offset,setOffset] = useState(0);
  const {data,status} = useRead<{items:{snapshot_id:string,label?:string}[]}>('/snapshots?limit=50&offset='+offset);
  return <div className="gx">
    <div className="gx-bar">
      <label>Snapshot
        <select value={snapshot} onChange={e=>setSnapshot(e.target.value)}>
          <option value="">Current versions</option>
          {snapshot && !data?.items.some(s=>s.snapshot_id===snapshot) && <option value={snapshot}>{snapshot}</option>}
          {data?.items.map(s=><option key={s.snapshot_id} value={s.snapshot_id}>{s.label && s.label+' · '}{s.snapshot_id}</option>)}
        </select>
      </label>
      {status}
      {(offset>0 || data?.items.length===50) && <>
        <button disabled={!offset} onClick={()=>setOffset(offset-50)}>Previous snapshots</button>
        <button disabled={data?.items.length!==50} onClick={()=>setOffset(offset+50)}>Next snapshots</button>
      </>}
    </div>
    <Workspace key={snapshot} snapshot={snapshot}/>
  </div>;
}

function Workspace({snapshot}:{snapshot:string}) {
  const [draft,setDraft] = useState('');
  const [selection,select] = useState(initial);
  const {q,entity_type,relation,offset,focus} = selection;
  const params = new URLSearchParams();
  if (snapshot) params.set('snapshot_id',snapshot);
  const stats = useRead<Stats>('/graph/statistics'+(snapshot?'?'+params:''));
  if (q) params.set('q',q);
  if (entity_type) params.set('entity_type',entity_type);
  if (relation) params.set('relation',relation);
  if (focus) { params.set('name',focus.name); params.set('kind',focus.type); }
  params.set('limit',String(pageSize));
  params.set('offset',String(offset));
  const path = '/graph/explore?'+params;
  const {data,status} = useRead<Graph>(path);
  const destination = useRef<'graph'|'list'|null>(null);
  const graphHeading = useRef<HTMLHeadingElement>(null);
  const listHeading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(()=>{
    if (!data || !destination.current) return;
    const target = destination.current==='graph' ? graphHeading.current : listHeading.current;
    target?.focus();
    destination.current = null;
  }, [data]);
  const recenter = (entity:Entity)=>{
    if (same(entity,data?.focus ?? null)) {
      graphHeading.current?.focus();
      return;
    }
    destination.current = 'graph';
    select({...selection,focus:entity});
  };
  const page = (offset:number)=>{
    destination.current = 'list';
    select({q,entity_type,relation,offset});
  };
  return <>
    {stats.status}
    {stats.data && <Statistics stats={stats.data}/>}
    <div className="gx-card">
      <form className="gx-controls" onSubmit={e=>{
        e.preventDefault();
        select({q:draft.trim(),entity_type,relation,offset:0});
      }}>
        <label>Find an entity
          <input type="search" placeholder="Search by name" value={draft} onChange={e=>setDraft(e.target.value)}/>
        </label>
        <label>Entity type
          <select value={entity_type} onChange={e=>select({q,entity_type:e.target.value,relation,offset:0})}>
            <option value="">All types</option>
            {stats.data?.entity_types.map(t=><option key={t.name} value={t.name}>{t.name}</option>)}
          </select>
        </label>
        <label>Relation
          <select value={relation} onChange={e=>select({...selection,relation:e.target.value})}>
            <option value="">All relations</option>
            {stats.data?.relations.map(t=><option key={t.name} value={t.name}>{t.name}</option>)}
          </select>
        </label>
        <button type="submit">Search</button>
        <button type="button" onClick={()=>{setDraft('');select(initial)}}>Reset</button>
      </form>
      {status && <div className="gx-pad">{status}</div>}
      {data && <div className="gx-layout">
        <div className="gx-results">
          <h2 ref={listHeading} tabIndex={-1}>Entities · {data.total.toLocaleString()}</h2>
          <div className="gx-scroll">
            {data.items.map(item=><button key={JSON.stringify(item)} aria-pressed={same(item,data.focus)}
              onClick={()=>recenter(item)}><strong>{item.name}</strong><small>{item.type}</small></button>)}
          </div>
          {(offset>0 || data.total>pageSize) && <div className="gx-pager">
            <button aria-label="Previous entities" disabled={!offset} onClick={()=>page(offset-pageSize)}>←</button>
            <span>{offset+1}–{offset+data.items.length}</span>
            <button aria-label="Next entities" disabled={offset+pageSize>=data.total} onClick={()=>page(offset+pageSize)}>→</button>
          </div>}
        </div>
        {data.focus ? <Neighborhood heading={graphHeading} key={path} focus={data.focus} graph={data} recenter={recenter}/>
          : <p className="gx-pad" role="status">{q || entity_type ? 'No matching entities. Try a different search or entity type.' : 'No entities in this selection.'}</p>}
      </div>}
    </div>
    {data?.focus && <Evidence graph={data} filtered={!!relation}/>}
  </>;
}

function Statistics({stats}:{stats:Stats}) {
  return <section aria-label="Graph statistics" className="gx-card">
    <dl className="gx-counts">
      {(['entities','assertions','documents','chunks','occurrences'] as const).map(key=>
        <div key={key}><dt>{key}</dt><dd>{stats[key].toLocaleString()}</dd></div>)}
    </dl>
    <details>
      <summary>Snapshot breakdown · {stats.entity_types.length} entity types · {stats.relations.length} relations</summary>
      <div className="gx-breakdown">
        {([['Entity types',stats.entity_types],['Relations',stats.relations]] as const).map(([title,counts])=>
          <div key={title}><h2>{title}</h2>
            {counts.map(({name,count})=><div key={name}><span>{name}</span><strong>{count.toLocaleString()}</strong></div>)}
          </div>)}
      </div>
    </details>
  </section>;
}

function same(a:Entity,b:Entity|null) {return a.name===b?.name && a.type===b.type}

function Neighborhood({heading,focus,graph,recenter}:{heading:React.Ref<HTMLHeadingElement>,focus:Entity,graph:Graph,recenter:(entity:Entity)=>void}) {
  const [start,setStart] = useState(0);
  const neighbors = new Map<string,{node:Entity,relations:string[]}>();
  for (const edge of graph.edges) {
    const head = {name:edge.head,type:edge.head_type};
    const node = same(head,focus) ? {name:edge.tail,type:edge.tail_type} : head;
    if (same(node,focus)) continue;
    const key = JSON.stringify(node);
    const entry = neighbors.get(key) ?? {node,relations:[]};
    if (!entry.relations.includes(edge.relation)) entry.relations.push(edge.relation);
    neighbors.set(key,entry);
  }
  const visible = [...neighbors.values()].slice(start,start+4);
  return <div className="gx-map">
    <div className="gx-map-title">
      <h2 ref={heading} tabIndex={-1} aria-live="polite">{focus.name} · {focus.type}</h2>
      {!!visible.length && <span>Select a neighbor to explore its connections.</span>}
    </div>
    <div className="gx-canvas">
      <svg width="100%" height="100%" aria-hidden="true">
        {visible.map((_,i)=><line key={i} x1="50%" y1="50%" x2={i%2?'76%':'24%'} y2={i===0 || i===3?'14%':'86%'}/>)}
      </svg>
      <div className="gx-center"><strong>{focus.name}</strong><small>{focus.type}</small></div>
      {visible.map(({node,relations},i)=><div key={i} className={'gx-point gx-pos'+i}>
        <button aria-label={'Explore '+node.name+' · '+node.type} title={node.name+' · '+node.type} onClick={()=>recenter(node)}>
          <strong>{node.name}</strong><small>{node.type}</small>
        </button>
        <span title={relations.join(', ')}>{relations.join(', ')}</span>
      </div>)}
    </div>
    {neighbors.size>4 && <div className="gx-pager">
      <button disabled={!start} onClick={()=>setStart(start-4)} aria-label="Previous neighbors">←</button>
      {start+1}–{start+visible.length} of {neighbors.size} neighbors
      <button disabled={start+4>=neighbors.size} onClick={()=>setStart(start+4)} aria-label="Next neighbors">→</button>
    </div>}
  </div>;
}

function Evidence({graph,filtered}:{graph:Graph,filtered:boolean}) {
  return <section className="gx-card gx-pad">
    <h2>Assertion sources · {graph.edge_total.toLocaleString()}</h2>
    {graph.edge_total>graph.edges.length && <p>Only the first {graph.edges.length} sources are shown here and in the graph. Filter by relation to narrow the results.</p>}
    {!graph.edges.length && <p>{filtered?'No assertions match this relation.':'This entity has no connections in this selection.'}</p>}
    {graph.edges.map((edge,i)=>{
      const source = new URLSearchParams({document_id:edge.document_id,version:edge.version,index:String(edge.input_index)});
      return <div className="gx-edge" key={i}>
        <div><strong>{edge.head}</strong> ({edge.head_type}) <b>→ {edge.relation} →</b> <strong>{edge.tail}</strong> ({edge.tail_type})</div>
        {edge.evidence_quote && <blockquote>{edge.evidence_quote}</blockquote>}
        <a href={'#Inspector?'+source}>Inspect source · {edge.document_id} · {edge.version} · Chunk {edge.input_index+1} →</a>
      </div>;
    })}
  </section>;
}

import {useEffect, useRef, useState} from 'react';
import {api} from './api';
import {GraphExplorer} from './features/explore/GraphExplorer';
import {Inspector} from './features/explore/Inspector';
import {Setup} from './features/setup';
import {Documents} from './features/documents';
import {Activity} from './features/activity';
import {Playground} from './features/playground';
import {Impact} from './features/impact';
import {PendingSubmissions} from './PendingSubmissions';
import {Developer} from './features/developer';

export type Status = {
  workspace_id: string;
  name: string;
  setup_state: string;
  active_generation: string | null;
  embedding_pinned: boolean;
  worker_alive: boolean;
  checks: {name: string; state: string; checked_at: string | null; message: string | null}[];
};

const pages = ['Overview', 'Documents', 'Explorer', 'Inspector', 'Playground', 'Impact', 'Activity', 'Developer', 'Setup'] as const;
type Page = typeof pages[number];
const labels = {Explorer:'Graph Explorer', Inspector:'Document Inspector'};
const title = (page:Page) => page === 'Explorer' || page === 'Inspector' ? labels[page] : page;
const icons:Record<Page,string> = {
  Overview:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  Explorer:'M9 6a3 3 0 1 0 6 0a3 3 0 1 0-6 0 M2 18a3 3 0 1 0 6 0a3 3 0 1 0-6 0 M16 18a3 3 0 1 0 6 0a3 3 0 1 0-6 0 M10 9l-4 6m8-6 4 6M8 18h8',
  Documents:'M4 4h6l2 3h8v13H4z M4 10h16',
  Inspector:'M12 21H4V3h11l4 4v4 M8 8h5M8 12h2 M12 16a4 4 0 1 0 8 0a4 4 0 1 0-8 0 M19 19l3 3',
  Playground:'M4 4h16v13H9l-5 4z M8 9h8M8 13h5',
  Activity:'M2 12h5l3-8 4 16 3-8h5',
  Impact:'M4 20V9m6 11V4m6 16v-7m5 7H2',
  Developer:'M7 6l-5 6 5 6m10-12 5 6-5 6M14 3l-4 18',
  Setup:'M3 7h3m5 0h10M3 17h10m5 0h3M6 7a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M13 17a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0',
};
function Icon({page}:{page:Page}) {
  return <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round"><path d={icons[page]}/></svg>;
}
const mobileLayout = '(max-width: 47.999rem)';

function currentPage(hash: string) {
  return pages.find(page => hash.split('?')[0] === '#' + page) ?? 'Overview';
}

function WorkspaceNav({page}: {page: ReturnType<typeof currentPage>}) {
  const [compact, setCompact] = useState(false);
  const links = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (typeof HTMLElement.prototype.showPopover !== 'function') return;
    const media = matchMedia(mobileLayout);
    const updateLayout = () => setCompact(media.matches);
    updateLayout();
    media.addEventListener('change', updateLayout);
    return () => media.removeEventListener('change', updateLayout);
  }, []);

  useEffect(() => {
    if (links.current?.hasAttribute('popover') && links.current.matches(':popover-open')) {
      links.current.hidePopover();
    }
  }, [page]);

  return (
    <header className="sidebar">
      <a className="brand" href="#Overview">
        <span className="mark" aria-hidden="true"><Icon page="Explorer"/></span>
        <span>Graphen <span className="studio">Studio</span></span>
      </a>
      <nav aria-label="Workspace">
        {compact && (
          <button className="nav-toggle" type="button" popoverTarget="workspace-links" aria-controls="workspace-links">
            Menu
          </button>
        )}
        <ul id="workspace-links" className="nav-links" ref={links} popover={compact ? 'auto' : undefined}>
          {pages.map(name => (
            <li key={name}>
              {['Overview','Playground','Activity'].includes(name) &&
                <span className="nav-section" aria-hidden="true">{name==='Overview'?'Workspace':name==='Playground'?'Experiment':'Manage'}</span>}
              <a
                href={'#' + name}
                aria-current={page === name ? 'page' : undefined}
                onClick={event => {
                  if (compact && page === name && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
                    links.current?.hidePopover();
                  }
                }}
              ><Icon page={name}/>{title(name)}</a>
            </li>
          ))}
        </ul>
      </nav>
    </header>
  );
}

function Overview({status}: {status?: Status}) {
  const ready = status?.setup_state === 'ready';
  return (
    <>
      <p className="lead">Manage document versions, ask questions, and trace answers back to their sources.</p>
      {ready && <section className="explore-banner">
        <div><h2>Explore your knowledge graph</h2>
          <p>Follow connections between entities and check each claim against its source.</p>
          <a className="action primary" href="#Explorer">Explore graph →</a>
          <a className="action" href="#Inspector">Inspect documents</a>
        </div>
        <svg viewBox="0 0 300 160" aria-hidden="true">
          <path d="M24 110L88 36 158 85 229 30 279 93 215 140 158 85 78 141 24 110 158 85 279 93M88 36L78 141M229 30L215 140" fill="none" stroke="#aaaaf5" strokeWidth="1.5"/>
          {[[24,110],[88,36],[158,85],[229,30],[279,93],[215,140],[78,141]].map(([x,y],i)=>
            <circle key={x} cx={x} cy={y} r={i===2?17:7+i%3*2} fill={i===2?'#4f46e5':i%2?'#8583ee':'#209c95'} stroke="white" strokeWidth="4"/>)}
        </svg>
      </section>}
      <div className="cards">
        <article>
          <h2>{ready ? 'Document workspace' : status?.setup_state === 'new' ? 'Start with setup' : 'Workspace setup'}</h2>
          <p>{ready
            ? 'Import files, activate document versions, and save snapshots of your corpus.'
            : 'Choose a language model and an embedding model to initialize your workspace.'}</p>
          <a className="action primary" href={ready ? '#Documents' : '#Setup'}>
            {ready ? 'Open documents' : 'Open setup'}
          </a>
        </article>
        <article>
          <h2>Execution history</h2>
          <p>See the state of imports, queries, and reports, and inspect any interrupted jobs.</p>
          <a className="action" href="#Activity">Open activity</a>
        </article>
      </div>
      {status && (
        <section>
          <h2>Last capability checks</h2>
          <ul className="checks">
            {status.checks.map(check => (
              <li key={check.name}>
                <span>{check.name}</span>
                <strong data-state={check.state}>{check.state}</strong>
                {check.checked_at
                  ? <time dateTime={check.checked_at}>{check.checked_at.slice(0, 16).replace('T', ' ')} UTC</time>
                  : <small>Not checked</small>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

export function App() {
  const [route, setRoute] = useState(location.hash);
  const page = currentPage(route);
  const [status, setStatus] = useState<Status>();
  const [error, setError] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const previousPage = useRef(page);

  useEffect(() => {
    const change = () => {
      if (location.hash === '#main-content') return;
      setRoute(location.hash);
    };
    window.addEventListener('hashchange', change);
    return () => window.removeEventListener('hashchange', change);
  }, []);

  useEffect(() => {
    document.title = title(page) + ' | Graphen Studio';
    if (previousPage.current !== page) heading.current?.focus();
    previousPage.current = page;
  }, [page]);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function read() {
      if (document.visibilityState === 'visible') {
        try {
          const next = await api.request<Status>('/status');
          if (active) {
            setStatus(next);
            setError('');
          }
        } catch (cause) {
          if (active) setError(String(cause));
        }
      }
      if (active) timer = setTimeout(() => void read(), 2000);
    }
    void read();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, []);

  const offline = !error && status?.worker_alive === false;
  const ready = status?.setup_state === 'ready';
  const setupState = error ? 'unavailable' : status?.setup_state ?? 'connecting';

  return (
    <div className="layout">
      <a className="skip-link action" href="#main-content" onClick={event => {
        event.preventDefault();
        heading.current?.focus();
      }}>Skip to main content</a>
      <WorkspaceNav page={page}/>
      <main>
        <header className="workspace-bar">
          <span className="workspace-name">{status?.name ?? 'Graphen workspace'}</span>
          <span className="badge" data-state={setupState}>Setup {setupState}</span>
        </header>
        <div className="content">
          <h1 id="main-content" ref={heading} tabIndex={-1}>
            {page === 'Overview' ? 'Workspace overview' : title(page)}
          </h1>
          <div role="status">
            {error ? (
              <p className="notice"><strong>Workspace status unavailable.</strong> {error}</p>
            ) : offline && (
              <p className="notice">
                <strong>Worker offline.</strong> New jobs cannot run. You can still browse saved results.
              </p>
            )}
          </div>
          <PendingSubmissions/>
          {page === 'Overview' && <Overview status={status}/>}
          {page === 'Setup' && (status ? <Setup status={status}/> : !error && <p>Loading setup…</p>)}
          {page === 'Documents' && <Documents status={status}/>}
          {(page === 'Explorer' || page === 'Inspector') && (
            ready ? (page === 'Explorer' ? <GraphExplorer/> : <Inspector key={route}/>) :
            status ? <section className="panel"><p>Complete setup to browse your knowledge base.</p>
              <a className="action primary" href="#Setup">Open setup</a></section> :
            !error && <p>Loading workspace…</p>
          )}
          {page === 'Activity' && <Activity/>}
          {page === 'Playground' && <Playground ready={ready}/>}
          {page === 'Impact' && <Impact ready={ready}/>}
          {page === 'Developer' && <Developer ready={ready}/>}
        </div>
      </main>
    </div>
  );
}

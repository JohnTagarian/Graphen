import {useEffect, useRef, useState} from 'react';
import {api} from './api';
import {GraphExplorer} from './features/explore/GraphExplorer';
import {Inspector} from './features/explore/Inspector';
import {Setup} from './features/setup';
import {Documents} from './features/documents';
import {Activity} from './features/activity';
import {Playground} from './features/playground';
import {Impact} from './features/impact';
import {Overview} from './features/overview';
import {PendingSubmissions} from './PendingSubmissions';
import {Developer} from './features/developer';
import {StatusBadge} from './ui';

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
export type Page = typeof pages[number];
/** Inspector is reached from Documents and Explorer; it keeps its deep link but has no sidebar entry. */
const navigation: {section: string; pages: Page[]}[] = [
  {section: 'Knowledge', pages: ['Overview', 'Documents', 'Explorer']},
  {section: 'Experiment', pages: ['Playground', 'Impact']},
  {section: 'Manage', pages: ['Activity', 'Developer', 'Setup']},
];
const labels: Partial<Record<Page, string>> = {Explorer: 'Graph Explorer', Inspector: 'Document Inspector'};
const descriptions: Record<Page, string> = {
  Overview: 'Corpus health, recent activity and the next step',
  Documents: 'Upload, version, rename and remove the documents in your corpus',
  Explorer: 'Entities and relationships extracted from your documents',
  Inspector: 'Read a document version chunk by chunk with its extracted facts',
  Playground: 'Ask questions and trace each answer back to its evidence',
  Impact: 'Compare saved answers between two corpus snapshots',
  Activity: 'Every job Studio ran, with its saved result',
  Developer: 'Export a snapshot-pinned configuration for the Python SDK',
  Setup: 'Language model, embedding model and workspace initialization',
};
export const title = (page: Page) => labels[page] ?? page;
const icons: Record<Page, string> = {
  Overview: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  Explorer: 'M9 6a3 3 0 1 0 6 0a3 3 0 1 0-6 0 M2 18a3 3 0 1 0 6 0a3 3 0 1 0-6 0 M16 18a3 3 0 1 0 6 0a3 3 0 1 0-6 0 M10 9l-4 6m8-6 4 6M8 18h8',
  Documents: 'M4 4h6l2 3h8v13H4z M4 10h16',
  Inspector: 'M12 21H4V3h11l4 4v4 M8 8h5M8 12h2 M12 16a4 4 0 1 0 8 0a4 4 0 1 0-8 0 M19 19l3 3',
  Playground: 'M4 4h16v13H9l-5 4z M8 9h8M8 13h5',
  Activity: 'M2 12h5l3-8 4 16 3-8h5',
  Impact: 'M4 20V9m6 11V4m6 16v-7m5 7H2',
  Developer: 'M7 6l-5 6 5 6m10-12 5 6-5 6M14 3l-4 18',
  Setup: 'M3 7h3m5 0h10M3 17h10m5 0h3M6 7a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M13 17a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0',
};
function Icon({page}: {page: Page}) {
  return <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round"><path d={icons[page]}/></svg>;
}
const mobileLayout = '(max-width: 47.999rem)';

function currentPage(hash: string): Page {
  return pages.find(page => hash.split('?')[0] === '#' + page) ?? 'Overview';
}

function WorkspaceNav({page, status, error}: {page: Page; status?: Status; error: string}) {
  const [compact, setCompact] = useState(false);
  const links = useRef<HTMLUListElement>(null);
  const active = page === 'Inspector' ? 'Documents' : page;

  useEffect(() => {
    if (typeof HTMLElement.prototype.showPopover !== 'function') return;
    const media = matchMedia(mobileLayout);
    const updateLayout = () => setCompact(media.matches);
    updateLayout();
    media.addEventListener('change', updateLayout);
    return () => media.removeEventListener('change', updateLayout);
  }, []);

  useEffect(() => {
    if (links.current?.hasAttribute('popover') && links.current.matches(':popover-open')) links.current.hidePopover();
  }, [page]);

  const worker = error ? 'unavailable' : !status ? 'connecting' : status.worker_alive ? 'ready' : 'offline';
  return (
    <header className="sidebar">
      <a className="brand" href="#Overview">
        <span className="mark" aria-hidden="true"><Icon page="Explorer"/></span>
        <span className="brand-name">Graphen <span className="studio">Studio</span></span>
      </a>
      <nav aria-label="Workspace">
        {compact && (
          <button className="nav-toggle" type="button" popoverTarget="workspace-links" aria-controls="workspace-links">Menu</button>
        )}
        <ul id="workspace-links" className="nav-links" ref={links} popover={compact ? 'auto' : undefined}>
          {navigation.flatMap(group => group.pages.map((name, index) => (
            <li key={name}>
              {index === 0 && <span className="nav-section" aria-hidden="true">{group.section}</span>}
              <a
                href={'#' + name}
                aria-current={active === name ? 'page' : undefined}
                onClick={event => {
                  if (compact && page === name && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) links.current?.hidePopover();
                }}
                title={title(name)}
              ><Icon page={name}/><span className="nav-label">{title(name)}</span></a>
            </li>
          )))}
        </ul>
      </nav>
      <div className="sidebar-footer">
        <span className="workspace-name">{status?.name ?? 'Graphen workspace'}</span>
        <span className="status-dot" data-state={worker === 'ready' ? 'ready' : worker === 'connecting' ? 'checking' : 'offline'}>
          Worker {worker === 'ready' ? 'running' : worker}
        </span>
      </div>
    </header>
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
  const workerState = error ? 'unavailable' : !status ? 'connecting' : status.worker_alive ? 'ready' : 'offline';
  const needsSetup = (page === 'Explorer' || page === 'Inspector') && !ready;

  return (
    <div className="layout">
      <a className="skip-link action" href="#main-content" onClick={event => {
        event.preventDefault();
        heading.current?.focus();
      }}>Skip to main content</a>
      <WorkspaceNav page={page} status={status} error={error}/>
      <main>
        <header className="topbar">
          <div className="topbar-title">
            <h1 id="main-content" ref={heading} tabIndex={-1}>{page === 'Overview' ? 'Workspace overview' : title(page)}</h1>
            <p>{descriptions[page]}</p>
          </div>
          <div className="topbar-status">
            <span className="status-dot topbar-worker" data-state={workerState === 'ready' ? 'ready' : workerState === 'connecting' ? 'checking' : 'offline'}>
              Worker {workerState === 'ready' ? 'running' : workerState}
            </span>
            <StatusBadge state={setupState}>Setup {setupState}</StatusBadge>
          </div>
        </header>
        <div className="content">
          <div className="notices">
            <div role="status" className={error ? 'banner danger' : offline ? 'banner' : undefined}>
              {error ? (
                <span><strong>Workspace status unavailable.</strong> {error}</span>
              ) : offline && (
                <span><strong>Worker offline.</strong> New jobs cannot run. You can still browse saved results.</span>
              )}
            </div>
            <PendingSubmissions/>
          </div>
          {page === 'Overview' && <Overview status={status}/>}
          {page === 'Setup' && (status ? <Setup status={status}/> : !error && <p className="page">Loading setup…</p>)}
          {page === 'Documents' && <Documents status={status}/>}
          {(page === 'Explorer' || page === 'Inspector') && (
            !needsSetup ? (page === 'Explorer' ? <GraphExplorer/> : <Inspector key={route}/>) :
            status ? <div className="page"><div className="empty"><h3>Complete setup to browse your knowledge base</h3>
              <a className="action primary" href="#Setup">Open setup</a></div></div> :
            !error && <p className="page">Loading workspace…</p>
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

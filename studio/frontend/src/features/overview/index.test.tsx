import {render,screen,waitFor,within} from '@testing-library/react';
import {vi,it,expect,beforeEach} from 'vitest';
import {Overview} from './index';
import {api} from '../../api';
vi.mock('../../api',()=>({api:{request:vi.fn()}}));

const ready={workspace_id:'w',name:'HR',setup_state:'ready',active_generation:'g1',embedding_pinned:true,worker_alive:true,
 checks:[{name:'database',state:'ok',checked_at:null,message:null},{name:'provider',state:'failed',checked_at:null,message:'Key rejected'}]};
const documents={items:[{document_id:'leave',current_version:'v2',title:'Leave policy',version_count:2,updated_at:'2026-12-11T00:00:00Z'},{document_id:'pump',current_version:null,version_count:1,updated_at:'2026-12-01T00:00:00Z'}]};
const queries={items:[{id:'run-1',created_at:'2026-12-11T00:00:00Z',result:{question:'How many days of annual leave?',status:'answered'}}]};
const jobs={items:[{id:'job-running-1',kind:'ingest',state:'running',stage:'extracting',created_at:'2026-12-11T00:00:00Z'},{id:'job-failed-2',kind:'delete',state:'failed',stage:'failed',created_at:'2026-12-10T00:00:00Z'}]};
const graph={entity_types:[{name:'Person',count:3},{name:'Policy',count:2}],relations:[{name:'APPLIES_TO',count:4}]};
function kpi(label:string){return within(screen.getByLabelText('Workspace totals')).getByText(label,{selector:'dt'}).parentElement!}
beforeEach(()=>{vi.mocked(api.request).mockReset()});

it('shows real KPIs, a health strip and recent documents, queries and jobs with links',async()=>{
 vi.mocked(api.request).mockImplementation(async path=>path.startsWith('/documents')?documents:path.startsWith('/queries')?queries:path.startsWith('/jobs')?jobs:path.startsWith('/graph/overview')?graph:{});
 render(<Overview status={ready}/>);
 await screen.findByRole('link',{name:'Leave policy'});
 await waitFor(()=>expect(within(kpi('Entities')).getByText('5')).toBeInTheDocument());
 expect(within(kpi('Documents')).getByText('2')).toBeInTheDocument();
 expect(within(kpi('Active versions')).getByText('1')).toBeInTheDocument();
 expect(within(kpi('Relationships')).getByText('4')).toBeInTheDocument();
 expect(within(kpi('Saved queries')).getByText('1')).toBeInTheDocument();
 expect(within(kpi('Active jobs')).getByText('1 failed recently')).toBeInTheDocument();
 expect(screen.getByRole('link',{name:'Leave policy'})).toHaveAttribute('href','#Documents?document=leave');
 expect(screen.getByRole('link',{name:'How many days of annual leave?'})).toHaveAttribute('href','?run=run-1#Playground');
 expect(screen.getByRole('link',{name:'Import'})).toHaveAttribute('href','?job=job-running-1#Activity');
 const health=screen.getByRole('list',{name:'Workspace health'});
 expect(within(health).getByText('Provider')).toBeInTheDocument();expect(within(health).getByText('failed')).toBeInTheDocument();
 expect(screen.queryByText('Next step')).not.toBeInTheDocument();
 expect(screen.queryByRole('alert')).not.toBeInTheDocument();
 expect(api.request).toHaveBeenCalledWith('/jobs?limit=5&offset=0');
});

it('keeps the rest of the dashboard when some endpoints fail',async()=>{
 vi.mocked(api.request).mockImplementation(async path=>{
  if(path.startsWith('/graph')||path.startsWith('/queries'))throw new Error('Catalog busy');
  return path.startsWith('/documents')?documents:path.startsWith('/jobs')?jobs:{};
 });
 render(<Overview status={ready}/>);
 await screen.findByRole('link',{name:'Leave policy'});
 expect(await screen.findByRole('alert')).toHaveTextContent('Some figures are unavailable (saved queries, graph totals)');
 expect(within(kpi('Entities')).getByText('Unavailable')).toBeInTheDocument();
 expect(within(kpi('Saved queries')).getByText('—')).toBeInTheDocument();
 expect(within(kpi('Documents')).getByText('2')).toBeInTheDocument();
 expect(screen.getByText(/Saved queries are unavailable: Catalog busy/)).toBeInTheDocument();
 expect(screen.getByRole('link',{name:'Import'})).toBeInTheDocument();
 expect(api.request).toHaveBeenCalledWith('/graph/statistics');
});

it('points to setup before the workspace is ready and does not read the catalogue',async()=>{
 vi.mocked(api.request).mockResolvedValue({items:[]});
 render(<Overview status={{...ready,setup_state:'new',checks:[]}}/>);
 expect(screen.getByText('Start with setup')).toBeInTheDocument();
 expect(screen.getByRole('link',{name:'Open setup'})).toHaveAttribute('href','#Setup');
 await waitFor(()=>expect(api.request).toHaveBeenCalledWith('/jobs?limit=5&offset=0'));
 expect(vi.mocked(api.request).mock.calls.some(([path])=>path.startsWith('/documents')||path.startsWith('/graph'))).toBe(false);
 expect(within(kpi('Documents')).getByText('After setup')).toBeInTheDocument();
});

it('suggests importing a first document when the corpus is empty',async()=>{
 vi.mocked(api.request).mockResolvedValue({items:[]});
 render(<Overview status={ready}/>);
 expect(await screen.findByText('Import your first document')).toBeInTheDocument();
 expect(screen.getByRole('link',{name:'Go to Documents'})).toHaveAttribute('href','#Documents');
});

import {render,screen,waitFor,fireEvent,within} from '@testing-library/react';
import {vi,it,expect,beforeEach} from 'vitest';
import {Activity} from './index';
import {api} from '../../api';
vi.mock('../../api',()=>({api:{request:vi.fn()}}));
beforeEach(()=>{history.replaceState(null,'','/#Activity');vi.mocked(api.request).mockReset()});
it('reloads stored jobs and does not resubmit operations',async()=>{
 vi.mocked(api.request).mockResolvedValue({items:[{id:'saved-job',kind:'ingest',state:'failed',stage:'failed',created_at:'2026-12-06T00:00:00Z',error:{message:'Some chunks failed'}}]});
 render(<Activity/>);
 await waitFor(()=>expect(screen.getByText('saved-job',{exact:true})).toBeInTheDocument());
 expect(screen.getByText('failed',{exact:true})).toBeInTheDocument();
 expect(api.request).toHaveBeenCalledWith('/jobs?limit=50&offset=0');
});
it('opens a deletion receipt in the detail pane and filters the list',async()=>{
 const jobs=[{id:'delete-job',kind:'delete',state:'completed',stage:'completed',created_at:'2026-12-12T00:00:00Z',result_ref:{kind:'deletion',id:'delete-job'}},{id:'running-job',kind:'ingest',state:'running',stage:'extracting',created_at:'2026-12-12T00:01:00Z'}];
 vi.mocked(api.request).mockImplementation(async path=>path.startsWith('/jobs?')?{items:jobs}:path==='/jobs/delete-job'?jobs[0]:path==='/jobs/delete-job/result'?{document_id:'leave',versions:['v1'],removed_snapshot_ids:['s1']}:{});
 render(<Activity/>);
 fireEvent.click(await screen.findByRole('button',{name:'delete-job'}));
 const detail=screen.getByRole('region',{name:'Job details'});
 expect(within(detail).getByRole('heading',{name:'Deletion'})).toBeInTheDocument();
 expect(await within(detail).findByRole('heading',{name:'Saved result'})).toBeInTheDocument();
 expect(within(detail).getByText(/removed_snapshot_ids/)).toBeInTheDocument();
 expect(location.search).toBe('?job=delete-job');
 fireEvent.click(screen.getByRole('radio',{name:'Active'}));
 expect(screen.queryByRole('button',{name:'delete-job'})).not.toBeInTheDocument();
 expect(screen.getByRole('button',{name:'running-job'})).toBeInTheDocument();
});

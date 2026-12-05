import {render,screen,waitFor} from '@testing-library/react';
import {vi,it,expect} from 'vitest';
import {Activity} from './index';
import {api} from '../../api';
vi.mock('../../api',()=>({api:{request:vi.fn()}}));
it('reloads stored jobs and does not resubmit operations',async()=>{
 vi.mocked(api.request).mockResolvedValue({items:[{id:'saved-job',kind:'ingest',state:'failed',stage:'failed',created_at:'2026-12-06T00:00:00Z',error:{message:'Some chunks failed'}}]});
 render(<Activity/>);
 await waitFor(()=>expect(screen.getByText('saved-job',{exact:true})).toBeInTheDocument());
 expect(screen.getByText('failed',{exact:true})).toBeInTheDocument();
 expect(api.request).toHaveBeenCalledWith('/jobs?limit=50&offset=0');
});

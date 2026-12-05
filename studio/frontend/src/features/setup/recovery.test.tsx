import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import {vi,it,expect} from 'vitest';
import {Setup} from './index';
import {api,submit} from '../../api';
vi.mock('../../api',()=>({api:{request:vi.fn()},submit:vi.fn()}));vi.mock('../../JobView',()=>({JobView:()=>null}));
it('restores the pinned unpromoted candidate and allows explicit initialization after refresh',async()=>{
 vi.mocked(api.request).mockResolvedValue({active:null,recovery_candidate:{candidate_id:'pinned-candidate',name:'HR',embedding:{model:'custom/model',revision:'fixed',dimension:2,normalize:true,device:'cpu'},llm:{provider:'openrouter',model:'test/model',base_url:'https://openrouter.ai/api/v1',key_configured:true},provider_tested:true}});
 vi.mocked(submit).mockResolvedValue({job_id:'setup-retry'});
 render(<Setup status={{workspace_id:'w',name:'HR',setup_state:'degraded',active_generation:null,embedding_pinned:true,worker_alive:true,checks:[]}}/>);
 await waitFor(()=>expect(screen.getByLabelText('Embedding model')).toHaveValue('custom/model'));expect(screen.getByLabelText('Embedding model')).toBeDisabled();expect(screen.getByLabelText('Dimension')).toHaveValue(2);expect(screen.queryByLabelText('API key')).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Initialize workspace'}));await waitFor(()=>expect(submit).toHaveBeenCalledWith('/setup',{candidate_id:'pinned-candidate'}));
});

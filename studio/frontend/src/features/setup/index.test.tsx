import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import {vi,it,expect} from 'vitest';
import {Setup} from './index';
import {api} from '../../api';
vi.mock('../../api',()=>({api:{request:vi.fn()},submit:vi.fn()}));
it('saves a candidate, clears the key, and requires an explicit provider test',async()=>{
 vi.mocked(api.request).mockResolvedValueOnce({active:null}).mockResolvedValueOnce({candidate_id:'candidate-1',llm:{key_configured:true}});
 render(<Setup status={{workspace_id:'w',name:'HR',setup_state:'new',active_generation:null,embedding_pinned:false,worker_alive:true,checks:[]}}/>);
 fireEvent.change(screen.getByLabelText('Model ID'),{target:{value:'test/model'}});
 const key=screen.getByLabelText('API key');fireEvent.change(key,{target:{value:'private-test-key'}});
 fireEvent.click(screen.getByRole('button',{name:'Save candidate'}));
 await waitFor(()=>expect(screen.getByText('Candidate saved')).toBeInTheDocument());
 expect(key).toHaveValue('');
 expect(screen.getByRole('button',{name:'Test provider'})).toBeDisabled();
 expect(screen.getByRole('button',{name:'Initialize workspace'})).toBeDisabled();
 expect(JSON.stringify(sessionStorage)).not.toContain('private-test-key');
 fireEvent.change(screen.getByLabelText('Model ID'),{target:{value:'different/model'}});
 expect(screen.queryByText('Candidate saved')).not.toBeInTheDocument();
});

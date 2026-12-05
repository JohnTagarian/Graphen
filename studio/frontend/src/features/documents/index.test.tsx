import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import {vi,it,expect} from 'vitest';
import {Documents} from './index';
import {api} from '../../api';
vi.mock('../../api',()=>({api:{request:vi.fn()},submit:vi.fn()}));
it('uploads without SDK calls and requires explicit preparation before preview',async()=>{
 vi.mocked(api.request).mockResolvedValue({upload_id:'upload-1',name:'policy.txt',size:11,sha256:'abc'});
 render(<Documents/>);
 fireEvent.change(screen.getByLabelText('Document file'),{target:{files:[new File(['Policy text'],'policy.txt',{type:'text/plain'})]}});
 fireEvent.click(screen.getByRole('button',{name:'Upload file'}));
 await waitFor(()=>expect(screen.getByText('policy.txt',{exact:true})).toBeInTheDocument());
 expect(vi.mocked(api.request).mock.calls.filter(([path])=>path==='/uploads')).toHaveLength(1);
 expect(screen.getByRole('button',{name:'Prepare preview'})).toBeEnabled();
 expect(screen.queryByRole('button',{name:'Import document'})).not.toBeInTheDocument();
 fireEvent.change(screen.getByLabelText('Document file'),{target:{files:[new File(['New'],'next.txt')]}});
 expect(screen.queryByRole('button',{name:'Prepare preview'})).not.toBeInTheDocument();
});

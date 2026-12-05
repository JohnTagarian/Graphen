import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import {it,expect,vi} from 'vitest';
import {Developer} from './index';
import {api} from '../../api';
vi.mock('../../api',()=>({api:{request:vi.fn(),download:vi.fn()}}));
it('requires a chosen snapshot and a separate explicit secret action',async()=>{
 vi.mocked(api.request).mockResolvedValue({items:[{snapshot_id:'s1',versions:{doc:'v1'}}]});
 render(<Developer ready/>);
 await screen.findByRole('option',{name:/s1/});
 expect(screen.getByRole('button',{name:'Download SDK bundle'})).toBeDisabled();
 fireEvent.change(screen.getByLabelText(/Export snapshot/),{target:{value:'s1'}});
 fireEvent.click(screen.getByRole('button',{name:'Download SDK bundle'}));
 await waitFor(()=>expect(api.download).toHaveBeenCalledWith('/developer/config?snapshot_id=s1','graphen-sdk-workspace.zip'));
 expect(screen.getByRole('button',{name:'Download database .env'})).toBeDisabled();
 fireEvent.click(screen.getByLabelText('Export the database credential separately'));
 fireEvent.click(screen.getByRole('button',{name:'Download database .env'}));
 await waitFor(()=>expect(api.download).toHaveBeenCalledWith('/developer/database-secret','graphen.env',{method:'POST'}));
});

import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import {vi,it,expect} from 'vitest';
import {Documents} from './index';
import {api,submit} from '../../api';
vi.mock('../../api',()=>({api:{request:vi.fn()},submit:vi.fn()}));
vi.mock('../../JobView',()=>({JobView:()=>null,describeError:(e:unknown)=>String(e)}));
it('reopens the exact prepared original and import draft after navigation and a key-only generation change',async()=>{
 sessionStorage.clear();history.replaceState(null,'','/#Documents');
 const preview={manifest_id:'saved-preview',upload_id:'original-upload',name:'original.txt',size:15,chunk_count:1,warnings:[],parser_version:'utf8-v1',chunker_version:'v1',config:{chunk_size:1200,overlap:150}};
 vi.mocked(api.request).mockImplementation(async(path:string)=>path.startsWith('/preparations?')?{items:[preview]}:path==='/preparations/saved-preview'?preview:path.includes('/chunks')?{items:[{input_index:0,text:'Policy evidence',page_number:null,source_start:0,source_end:15}]}:{items:[]});
 vi.mocked(submit).mockResolvedValue({job_id:'retry-job'});
 const status={workspace_id:'w',name:'HR',setup_state:'ready',active_generation:'generation-1',embedding_pinned:true,worker_alive:true,checks:[]};
 const view=render(<Documents status={status}/>);
 fireEvent.click(screen.getByRole('button',{name:'Add document'}));
 fireEvent.click(await screen.findByRole('tab',{name:/Saved previews/}));
 const reopen=await screen.findByRole('button',{name:/Reopen.*original.txt/});fireEvent.click(reopen);
 await screen.findByRole('heading',{name:'Saved chunk preview'});fireEvent.change(screen.getByLabelText('Document ID'),{target:{value:'policy'}});fireEvent.change(screen.getByLabelText('Version'),{target:{value:'v1'}});view.unmount();
 // Returning to Documents reopens the drawer on the same saved preview (the ?preparation marker survives navigation).
 render(<Documents status={{...status,active_generation:'generation-2'}}/>);
 await waitFor(()=>expect(screen.getByLabelText('Document ID')).toHaveValue('policy'));expect(screen.getByLabelText('Version')).toHaveValue('v1');expect(screen.getByText('Policy evidence')).toBeInTheDocument();
 fireEvent.click(screen.getByLabelText('Allow extraction requests (may incur cost)'));fireEvent.click(screen.getByRole('button',{name:'Import document'}));
 await waitFor(()=>expect(submit).toHaveBeenCalledWith('/imports',expect.objectContaining({manifest_id:'saved-preview',document_id:'policy',version:'v1',config_generation:'generation-2'})));
 expect(vi.mocked(api.request).mock.calls.some(([path,init])=>path==='/uploads'&&init?.method==='POST')).toBe(false);
 // The import is tracked outside the drawer and the target document is selected.
 await screen.findByText('Import policy · v1');expect(screen.queryByRole('heading',{name:'Saved chunk preview'})).not.toBeInTheDocument();
 expect(location.hash).toBe('#Documents?document=policy');
 history.replaceState(null,'','/');
});

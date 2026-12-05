import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import {vi,it,expect} from 'vitest';
import {ImportForm} from './ImportForm';
import {submit} from '../../api';
vi.mock('../../api',()=>({submit:vi.fn()}));
it('requires cost confirmation and every warning before immutable import',async()=>{
 vi.mocked(submit).mockResolvedValue({job_id:'import-job'});const done=vi.fn();
 render(<ImportForm generation="g1" manifest={{manifest_id:'m1',upload_id:'u1',parser_version:'v1',chunker_version:'v1',chunk_count:1,config:{chunk_size:1200,overlap:150},warnings:[{id:'empty-page:2',code:'EMPTY_PAGE',page_number:2,message:'Empty page'}]}} onSubmitted={done}/>);
 fireEvent.change(screen.getByLabelText('Document ID'),{target:{value:'pump'}});fireEvent.change(screen.getByLabelText('Version'),{target:{value:'v1'}});
 expect(screen.getByRole('button',{name:'Import document'})).toBeDisabled();
 fireEvent.click(screen.getByLabelText('Allow extraction requests (may incur cost)'));
 expect(screen.getByRole('button',{name:'Import document'})).toBeDisabled();
 fireEvent.click(screen.getByLabelText('Acknowledge page 2: Empty page'));
 fireEvent.click(screen.getByRole('button',{name:'Import document'}));
 await waitFor(()=>expect(done).toHaveBeenCalledWith('import-job'));
 expect(submit).toHaveBeenCalledWith('/imports',{manifest_id:'m1',document_id:'pump',version:'v1',config_generation:'g1',acknowledged_warning_ids:['empty-page:2']});
});
it('requires new cost confirmation when active generation changes',()=>{
 const manifest={manifest_id:'m1',upload_id:'u1',parser_version:'v1',chunker_version:'v1',chunk_count:1,config:{chunk_size:1200,overlap:150},warnings:[]};
 const view=render(<ImportForm generation="g1" manifest={manifest} onSubmitted={()=>{}}/>);
 fireEvent.click(screen.getByLabelText('Allow extraction requests (may incur cost)'));
 expect(screen.getByRole('button',{name:'Import document'})).toBeEnabled();
 view.rerender(<ImportForm generation="g2" manifest={manifest} onSubmitted={()=>{}}/>);
 expect(screen.getByRole('button',{name:'Import document'})).toBeDisabled();
});

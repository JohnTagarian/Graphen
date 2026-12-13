import {render,screen,fireEvent,waitFor,within} from '@testing-library/react';
import {vi,it,expect,beforeEach} from 'vitest';
import {ImportForm} from './ImportForm';
import {api,submit} from '../../api';
vi.mock('../../api',()=>({submit:vi.fn(),api:{request:vi.fn()}}));
const docs=[{document_id:'leave',title:'Leave policy',current_version:'v2',version_count:2},{document_id:'legal-hold',title:null,current_version:null,version_count:1}];
function route(path:string):unknown{
 const params=new URLSearchParams(path.split('?')[1]);
 if(path.startsWith('/documents?')){const q=(params.get('q')??'').toLowerCase();return {items:docs.filter(d=>d.document_id.includes(q)||(d.title??'').toLowerCase().includes(q))};}
 if(path.startsWith('/document-versions?'))return {items:({leave:[{version:'v1'},{version:'v2'}],'legal-hold':[{version:'2026-01'}]} as Record<string,unknown[]>)[params.get('document_id')??'']??[]};
 return {items:[]};
}
const plain={manifest_id:'m3',upload_id:'u1',parser_version:'v1',chunker_version:'v1',chunk_count:1,config:{chunk_size:1200,overlap:150},warnings:[]};
beforeEach(()=>{sessionStorage.clear();vi.mocked(api.request).mockReset().mockImplementation(async path=>route(path));vi.mocked(submit).mockReset();});
it('requires cost confirmation and every warning before immutable import',async()=>{
 vi.mocked(submit).mockResolvedValue({job_id:'import-job'});const done=vi.fn();
 render(<ImportForm generation="g1" manifest={{manifest_id:'m1',upload_id:'u1',parser_version:'v1',chunker_version:'v1',chunk_count:1,config:{chunk_size:1200,overlap:150},warnings:[{id:'empty-page:2',code:'EMPTY_PAGE',page_number:2,message:'Empty page'}]}} onSubmitted={done}/>);
 fireEvent.change(screen.getByLabelText('Document ID'),{target:{value:'pump'}});fireEvent.change(screen.getByLabelText('Version'),{target:{value:'v1'}});
 expect(screen.getByRole('button',{name:'Import document'})).toBeDisabled();
 fireEvent.click(screen.getByLabelText('Allow extraction requests (may incur cost)'));
 expect(screen.getByRole('button',{name:'Import document'})).toBeDisabled();
 fireEvent.click(screen.getByLabelText('Acknowledge page 2: Empty page'));
 fireEvent.click(screen.getByRole('button',{name:'Import document'}));
 await waitFor(()=>expect(done).toHaveBeenCalledWith('import-job',{document_id:'pump',version:'v1'}));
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
it('prefills an explicit new version over the saved draft',()=>{
 sessionStorage.setItem('graphen:import-draft:m2',JSON.stringify({document:'other',version:'x'}));
 render(<ImportForm generation="g1" prefill={{document_id:'leave',version:'v3'}} manifest={{manifest_id:'m2',upload_id:'u1',parser_version:'v1',chunker_version:'v1',chunk_count:1,config:{chunk_size:1200,overlap:150},warnings:[]}} onSubmitted={()=>{}}/>);
 expect(screen.getByLabelText('Document ID')).toHaveValue('leave');expect(screen.getByLabelText('Version')).toHaveValue('v3');
});

it('suggests existing documents and fills the next version when one is chosen',async()=>{
 render(<ImportForm generation="g1" manifest={plain} onSubmitted={()=>{}}/>);
 const id=screen.getByRole('combobox',{name:'Document ID'}),version=screen.getByRole('combobox',{name:'Version'});
 fireEvent.focus(id);fireEvent.change(id,{target:{value:'le'}});
 const list=await screen.findByRole('listbox',{name:'Existing documents'});
 await waitFor(()=>expect(within(list).getAllByRole('option').map(option=>option.textContent)).toEqual(['leaveLeave policycurrent v2 · 2 versions','legal-holdno current version · 1 version']));
 const options=within(list).getAllByRole('option');
 fireEvent.keyDown(id,{key:'ArrowDown'});
 expect(id).toHaveAttribute('aria-activedescendant',options[0].id);
 fireEvent.keyDown(id,{key:'Enter'});
 expect(id).toHaveValue('leave');
 await waitFor(()=>expect(version).toHaveValue('v3'));
 expect(screen.getByText('Existing: v1, v2. Next version filled in for you.')).toBeInTheDocument();
 expect(screen.getByText(/Existing document “Leave policy” · current v2/)).toBeInTheDocument();
 // Another document with its own scheme replaces the automatic version.
 fireEvent.change(id,{target:{value:'legal-hold'}});
 await waitFor(()=>expect(version).toHaveValue('2026-02'));
});

it('fills v1 for a new ID and never overwrites a version the user typed',async()=>{
 render(<ImportForm generation="g1" manifest={plain} onSubmitted={()=>{}}/>);
 const id=screen.getByRole('combobox',{name:'Document ID'}),version=screen.getByRole('combobox',{name:'Version'});
 fireEvent.change(id,{target:{value:'brand-new'}});
 await waitFor(()=>expect(version).toHaveValue('v1'));
 expect(screen.getByText(/New document\./)).toBeInTheDocument();
 fireEvent.change(version,{target:{value:'draft-a'}});
 fireEvent.change(id,{target:{value:'leave'}});
 await screen.findByText(/Existing: v1, v2\./);
 expect(version).toHaveValue('draft-a');
});

it('rejects a version that already exists for the chosen document',async()=>{
 render(<ImportForm generation="g1" manifest={plain} onSubmitted={()=>{}}/>);
 const id=screen.getByRole('combobox',{name:'Document ID'}),version=screen.getByRole('combobox',{name:'Version'});
 fireEvent.change(id,{target:{value:'leave'}});
 await waitFor(()=>expect(version).toHaveValue('v3'));
 fireEvent.change(version,{target:{value:'v2'}});
 // Shown under the field and, while the field has focus, above the suggested free version.
 expect(screen.getAllByText('v2 already exists for leave. Choose a new version, for example v3.')).toHaveLength(2);
 expect(within(screen.getByRole('listbox',{name:'Suggested version'})).getByRole('option',{name:/v3/})).toBeInTheDocument();
 expect(version).toHaveAttribute('aria-invalid','true');
 expect((version as HTMLInputElement).validationMessage).toBe('v2 already exists for leave. Choose a new version, for example v3.');
 fireEvent.click(screen.getByLabelText('Allow extraction requests (may incur cost)'));
 fireEvent.submit(version.closest('form')!);
 expect(submit).not.toHaveBeenCalled();
});

it('closes only the suggestion list on Escape',async()=>{
 render(<ImportForm generation="g1" manifest={plain} onSubmitted={()=>{}}/>);
 const id=screen.getByRole('combobox',{name:'Document ID'});
 fireEvent.focus(id);
 await screen.findByRole('listbox',{name:'Existing documents'});
 expect(id).toHaveAttribute('aria-expanded','true');
 // fireEvent returns false when the handler prevented the default (which keeps an enclosing <dialog> open).
 expect(fireEvent.keyDown(id,{key:'Escape'})).toBe(false);
 expect(id).toHaveAttribute('aria-expanded','false');
});

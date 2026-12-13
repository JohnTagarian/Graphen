import {render,screen,fireEvent,waitFor,within} from '@testing-library/react';
import {vi,it,expect,beforeEach} from 'vitest';
import {Documents} from './index';
import {api,submit} from '../../api';
vi.mock('../../api',()=>({api:{request:vi.fn()},submit:vi.fn()}));

const status={workspace_id:'w',name:'HR',setup_state:'ready',active_generation:'g1',embedding_pinned:true,worker_alive:true,checks:[]};
const leave={document_id:'leave',current_version:'v2',title:'Leave policy',description:'Annual leave rules',tags:['hr'],version_count:2,updated_at:'2026-12-10T00:00:00Z'};
const pump={document_id:'pump',current_version:null,title:null,description:null,tags:[],version_count:1,updated_at:null};
const versions=[{document_id:'leave',version:'v1',status:'ready',manifest_id:'m1',source:{original_name:'leave-v1.txt'},outcomes:[{},{}]},{document_id:'leave',version:'v2',status:'ready',manifest_id:'m2',source:{original_name:'leave-v2.txt'}}];
const snapshots=[{snapshot_id:'snap-before-0001',versions:{leave:'v1'},label:'Before policy'},{snapshot_id:'snap-after-0002',versions:{leave:'v2',pump:'v1'},label:null},{snapshot_id:'snap-pump-0003',versions:{pump:'v1'},label:'Pump only'}];
const preview={manifest_id:'saved-preview',upload_id:'u1',name:'original.txt',size:15,chunk_count:1,created_at:'2026-12-10T00:00:00Z',warnings:[],parser_version:'utf8-v1',chunker_version:'v1',config:{chunk_size:1200,overlap:150}};

function route(path:string):unknown{
 if(path.startsWith('/documents?'))return {items:[leave,pump].filter(d=>{const q=new URLSearchParams(path.split('?')[1]).get('q');return !q||d.document_id.includes(q)})};
 if(path.startsWith('/document-versions?'))return {items:new URLSearchParams(path.split('?')[1]).get('document_id')==='leave'?versions:[]};
 if(path.startsWith('/snapshots?'))return {items:snapshots};
 if(path.startsWith('/preparations?'))return {items:[preview]};
 if(path==='/preparations/saved-preview')return preview;
 if(path.includes('/chunks'))return {items:[{input_index:0,text:'Policy evidence',page_number:null,source_start:0,source_end:15}]};
 if(path.startsWith('/jobs/'))return {id:path.slice(6),kind:'delete',state:'queued',stage:'queued'};
 return {items:[]};
}
beforeEach(()=>{
 sessionStorage.clear();history.replaceState(null,'','/#Documents');
 vi.mocked(api.request).mockReset().mockImplementation(async path=>route(path));
 vi.mocked(submit).mockReset().mockResolvedValue({job_id:'job-1'});
});
async function openLeave(){
 render(<Documents status={status}/>);
 await screen.findByRole('heading',{name:'Leave policy'});
 await screen.findByRole('button',{name:'Activate v1'});
}

it('uploads without SDK calls and requires explicit preparation before preview',async()=>{
 vi.mocked(api.request).mockResolvedValue({upload_id:'upload-1',name:'policy.txt',size:11,sha256:'abc'});
 render(<Documents/>);
 fireEvent.click(screen.getByRole('button',{name:'Add document'}));
 fireEvent.change(screen.getByLabelText('Document file'),{target:{files:[new File(['Policy text'],'policy.txt',{type:'text/plain'})]}});
 fireEvent.click(screen.getByRole('button',{name:'Upload file'}));
 await waitFor(()=>expect(screen.getByText('policy.txt',{exact:true})).toBeInTheDocument());
 expect(vi.mocked(api.request).mock.calls.filter(([path])=>path==='/uploads')).toHaveLength(1);
 expect(screen.getByRole('button',{name:'Prepare preview'})).toBeEnabled();
 expect(screen.queryByRole('button',{name:'Import document'})).not.toBeInTheDocument();
 fireEvent.change(screen.getByLabelText('Document file'),{target:{files:[new File(['New'],'next.txt')]}});
 expect(screen.queryByRole('button',{name:'Prepare preview'})).not.toBeInTheDocument();
});

it('lists documents by title with the ID beneath, selects with aria-selected and moves with arrow keys',async()=>{
 await openLeave();
 const list=screen.getByRole('listbox',{name:'Documents'});
 const first=within(list).getByRole('option',{name:/Leave policy/});
 expect(first).toHaveAttribute('aria-selected','true');expect(within(first).getByText('leave')).toBeInTheDocument();
 const second=within(list).getByRole('option',{name:/pump/});expect(within(second).getByText('Inactive')).toBeInTheDocument();
 fireEvent.keyDown(list,{key:'ArrowDown'});
 await waitFor(()=>expect(second).toHaveAttribute('aria-selected','true'));
 expect(location.hash).toBe('#Documents?document=pump');
 expect(await screen.findByText('No current version')).toBeInTheDocument();
 expect(api.request).toHaveBeenCalledWith('/documents?limit=50&offset=0');
});

it('searches by title or ID with a debounced q parameter',async()=>{
 await openLeave();
 fireEvent.change(screen.getByRole('searchbox',{name:'Search documents'}),{target:{value:'pum'}});
 await waitFor(()=>expect(api.request).toHaveBeenCalledWith('/documents?limit=50&offset=0&q=pum'));
});

it('edits the display title, description and tags with a PUT of only the changed fields',async()=>{
 await openLeave();
 fireEvent.click(screen.getByRole('button',{name:'Edit details'}));
 const dialog=screen.getByRole('dialog',{name:'Edit details'});
 expect(within(dialog).getByText('leave')).toBeInTheDocument();
 fireEvent.change(within(dialog).getByLabelText('Title'),{target:{value:'  Leave handbook '}});
 const tags=within(dialog).getByLabelText('Tags');
 fireEvent.change(tags,{target:{value:'policy'}});fireEvent.keyDown(tags,{key:'Enter'});
 fireEvent.change(tags,{target:{value:'2026, policy,'}});
 fireEvent.click(within(dialog).getByRole('button',{name:'Remove tag hr'}));
 fireEvent.click(within(dialog).getByRole('button',{name:'Save details'}));
 await waitFor(()=>expect(submit).toHaveBeenCalledWith('/documents/leave/metadata',{title:'Leave handbook',tags:['policy','2026']},'/documents/leave/metadata','PUT'));
 expect(await screen.findByText('Update details of leave')).toBeInTheDocument();
 expect(screen.queryByRole('dialog',{name:'Edit details'})).not.toBeInTheDocument();
});

it('suggests titles from the document text and tags already used on other documents',async()=>{
 const tagged={...pump,tags:['maintenance','hr']};
 vi.mocked(api.request).mockImplementation(async path=>path.startsWith('/documents/inspect?')?{items:[{text:'ACME CORP\nAnnual Leave Policy\nOwner: HR team\n1. Scope'}]}
  :path.startsWith('/documents?')&&!path.includes('q=')?{items:[leave,tagged]}:route(path));
 await openLeave();
 fireEvent.click(screen.getByRole('button',{name:'Edit details'}));
 const dialog=screen.getByRole('dialog',{name:'Edit details'});
 const title=within(dialog).getByRole('combobox',{name:'Title'});
 fireEvent.change(title,{target:{value:''}});fireEvent.focus(title);
 const titles=await within(dialog).findByRole('listbox',{name:'Titles found in the document'});
 await waitFor(()=>expect(within(titles).getAllByRole('option').map(option=>option.querySelector('.suggest-value')?.textContent)).toEqual(['Annual Leave Policy','ACME CORP','Acme Corp']));
 fireEvent.click(within(titles).getByRole('option',{name:/Annual Leave Policy/}));
 expect(title).toHaveValue('Annual Leave Policy');
 const tags=within(dialog).getByRole('combobox',{name:'Tags'});
 fireEvent.focus(tags);
 const used=await within(dialog).findByRole('listbox',{name:'Tags used on other documents'});
 await within(used).findByRole('option',{name:/maintenance/});
 expect(within(used).queryByRole('option',{name:/^hr/})).not.toBeInTheDocument();
 fireEvent.keyDown(tags,{key:'ArrowDown'});fireEvent.keyDown(tags,{key:'Enter'});
 expect(within(dialog).getByRole('list',{name:'Current tags'})).toHaveTextContent('maintenance');
 expect(tags).toHaveValue('');
});

it('deactivates the current version with an expected-current check',async()=>{
 await openLeave();
 fireEvent.click(screen.getByRole('button',{name:'More actions for leave'}));
 fireEvent.click(screen.getByRole('menuitem',{name:'Deactivate'}));
 const dialog=screen.getByRole('dialog',{name:'Deactivate Leave policy?'});
 expect(within(dialog).getByText(/All versions, saved snapshots, answers and reports are kept/)).toBeInTheDocument();
 fireEvent.click(within(dialog).getByRole('button',{name:'Deactivate'}));
 await waitFor(()=>expect(submit).toHaveBeenCalledWith('/deactivations',{document_id:'leave',expected_current:'v2'},'deactivation:leave'));
 expect(await screen.findByText('Deactivate leave')).toBeInTheDocument();
 expect(within(screen.getByRole('region',{name:'Document operations'})).getByText('job-1')).toBeInTheDocument();
});

it('deletes a non-current version, names the snapshots it removes and disables deleting the current version',async()=>{
 await openLeave();
 const current=screen.getByRole('button',{name:'Delete version v2'});
 expect(current).toBeDisabled();
 expect(current).toHaveAccessibleDescription(/current version \(v2\) cannot be deleted/);
 fireEvent.click(screen.getByRole('button',{name:'Delete version v1'}));
 const dialog=screen.getByRole('dialog',{name:'Delete version v1 of leave?'});
 expect(within(dialog).getByText(/1 saved snapshot/)).toBeInTheDocument();
 expect(within(dialog).getByText(/Before policy/)).toBeInTheDocument();
 expect(within(dialog).getByText(/stay readable as history/)).toBeInTheDocument();
 fireEvent.click(within(dialog).getByRole('button',{name:'Delete version'}));
 await waitFor(()=>expect(submit).toHaveBeenCalledWith('/deletions',{document_id:'leave',version:'v1',expected_current:null},'deletion:leave:v1'));
});

it('requires typing the document ID before deleting the whole document and offers deactivation instead',async()=>{
 await openLeave();
 fireEvent.click(screen.getByRole('button',{name:'More actions for leave'}));
 fireEvent.click(screen.getByRole('menuitem',{name:'Delete document'}));
 const dialog=screen.getByRole('dialog',{name:'Delete Leave policy?'});
 expect(within(dialog).getByText(/2 saved snapshots/)).toBeInTheDocument();
 expect(within(dialog).getByText(/v1, v2/)).toBeInTheDocument();
 expect(within(dialog).getByRole('button',{name:'Deactivate instead'})).toBeInTheDocument();
 const confirm=within(dialog).getByRole('button',{name:'Delete document'});
 expect(confirm).toBeDisabled();
 fireEvent.change(within(dialog).getByLabelText('Type leave to confirm'),{target:{value:'Leave'}});
 expect(confirm).toBeDisabled();
 fireEvent.change(within(dialog).getByLabelText('Type leave to confirm'),{target:{value:'leave'}});
 expect(confirm).toBeEnabled();
 fireEvent.click(confirm);
 await waitFor(()=>expect(submit).toHaveBeenCalledWith('/deletions',{document_id:'leave',version:null,expected_current:'v2'},'deletion:leave:*'));
 expect(await screen.findByText('Delete leave')).toBeInTheDocument();
});

it('shows a readable error when a lifecycle write is rejected',async()=>{
 vi.mocked(submit).mockRejectedValue(Object.assign(new Error('Workspace is busy'),{code:'WORKSPACE_BUSY',status:409}));
 await openLeave();
 fireEvent.click(screen.getByRole('button',{name:'Delete version v1'}));
 fireEvent.click(within(screen.getByRole('dialog',{name:'Delete version v1 of leave?'})).getByRole('button',{name:'Delete version'}));
 expect(await screen.findByRole('alert')).toHaveTextContent('Workspace is busy Another operation is updating the workspace.');
});

it('refreshes the catalogue when an operation job finishes and links a finished import to its versions',async()=>{
 const states:Record<string,string>={};
 vi.mocked(api.request).mockImplementation(async path=>path.startsWith('/jobs/')?{id:'job-1',kind:'activate',state:states.job??'running',stage:'activating'}:route(path));
 await openLeave();
 fireEvent.click(screen.getByRole('button',{name:'Activate v1'}));
 const dialog=screen.getByRole('dialog',{name:'Confirm current version'});
 expect(within(dialog).getByText(/Expected current:/)).toHaveTextContent('Expected current: v2');
 fireEvent.click(within(dialog).getByRole('button',{name:'Confirm activation'}));
 await waitFor(()=>expect(submit).toHaveBeenCalledWith('/activations',{document_id:'leave',version:'v1',expected_current:'v2'}));
 await screen.findByText('activating');
 const before=vi.mocked(api.request).mock.calls.filter(([path])=>path.startsWith('/document-versions')).length;
 states.job='completed';window.dispatchEvent(new Event('focus'));
 await waitFor(()=>expect(vi.mocked(api.request).mock.calls.filter(([path])=>path.startsWith('/document-versions')).length).toBeGreaterThan(before));
});

it('renames a snapshot label inline with a synchronous PUT',async()=>{
 vi.mocked(api.request).mockImplementation(async(path,init)=>init?.method==='PUT'?{snapshot_id:'snap-before-0001',label:'Baseline'}:route(path));
 await openLeave();
 fireEvent.click(screen.getByRole('tab',{name:/Snapshots/}));
 expect(screen.queryByText('Pump only')).not.toBeInTheDocument();
 fireEvent.click(await screen.findByRole('button',{name:'Rename Before policy'}));
 fireEvent.change(screen.getByLabelText('Snapshot label'),{target:{value:' Baseline '}});
 fireEvent.click(screen.getByRole('button',{name:'Save'}));
 await waitFor(()=>expect(api.request).toHaveBeenCalledWith('/snapshots/snap-before-0001/label',{method:'PUT',body:JSON.stringify({label:'Baseline'})}));
 await waitFor(()=>expect(screen.queryByLabelText('Snapshot label')).not.toBeInTheDocument());
 fireEvent.click(screen.getByRole('radio',{name:'All snapshots'}));
 expect(screen.getByText('Pump only')).toBeInTheDocument();
});

it('deletes a saved preview and explains a 409 when it is still in use',async()=>{
 let inUse=true;
 vi.mocked(api.request).mockImplementation(async(path,init)=>{
  if(init?.method==='DELETE'){if(inUse)throw Object.assign(new Error('Preparation is in use'),{code:'PREPARATION_IN_USE',status:409});return undefined}
  return route(path);
 });
 await openLeave();
 fireEvent.click(screen.getByRole('button',{name:'Add document'}));
 fireEvent.click(screen.getByRole('tab',{name:/Saved previews/}));
 fireEvent.click(await screen.findByRole('button',{name:'Delete preview original.txt · saved-previe'}));
 const dialog=screen.getByRole('dialog',{name:'Delete saved preview?'});
 fireEvent.click(within(dialog).getByRole('button',{name:'Delete preview'}));
 expect(await within(dialog).findByRole('alert')).toHaveTextContent(/still in use/);
 expect(api.request).toHaveBeenCalledWith('/preparations/saved-preview',{method:'DELETE'});
 inUse=false;
 const fetches=vi.mocked(api.request).mock.calls.filter(([path])=>path.startsWith('/preparations?')).length;
 fireEvent.click(within(dialog).getByRole('button',{name:'Delete preview'}));
 await waitFor(()=>expect(screen.queryByRole('dialog',{name:'Delete saved preview?'})).not.toBeInTheDocument());
 await waitFor(()=>expect(vi.mocked(api.request).mock.calls.filter(([path])=>path.startsWith('/preparations?')).length).toBeGreaterThan(fetches));
});

it('opens the import drawer prefilled with the document ID and the next version',async()=>{
 await openLeave();
 fireEvent.click(screen.getByRole('button',{name:'Import new version'}));
 expect(screen.getByRole('dialog',{name:'Import new version of leave'})).toBeInTheDocument();
 fireEvent.click(screen.getByRole('tab',{name:/Saved previews/}));
 fireEvent.click(await screen.findByRole('button',{name:/Reopen.*original.txt/}));
 await screen.findByRole('heading',{name:'Saved chunk preview'});
 expect(screen.getByLabelText('Document ID')).toHaveValue('leave');expect(screen.getByLabelText('Version')).toHaveValue('v3');
});

it('summarises the deletion receipt when the delete job completes',async()=>{
 const receipt={document_id:'leave',versions:['v1'],document_deleted:false,removed_snapshot_ids:['snap-before-0001'],removed_chunks:3,removed_assertions:7,removed_entities:2};
 vi.mocked(api.request).mockImplementation(async path=>path==='/jobs/job-1/result'?receipt:path==='/jobs/job-1'?{id:'job-1',kind:'delete',state:'completed',stage:'completed',result_ref:{kind:'deletion',id:'job-1'}}:route(path));
 await openLeave();
 fireEvent.click(screen.getByRole('button',{name:'Delete version v1'}));
 fireEvent.click(within(screen.getByRole('dialog',{name:'Delete version v1 of leave?'})).getByRole('button',{name:'Delete version'}));
 expect(await screen.findByText('Removed v1: 1 snapshot, 3 chunks, 7 facts, 2 entities.')).toBeInTheDocument();
});

it('does not request a deleted document again from the stale list',async()=>{
 // The list still names the deleted document until its refresh returns; auto-select must not pick it again.
 let deleted=false;const after:string[]=[];
 vi.mocked(api.request).mockImplementation(async path=>{
  if(deleted)after.push(path);
  if(path==='/jobs/job-1'){deleted=true;return {id:'job-1',kind:'delete',state:'completed',stage:'completed',result_ref:{kind:'deletion',id:'job-1'}};}
  if(path==='/jobs/job-1/result')return {document_id:'leave',versions:['v1','v2'],document_deleted:true,removed_snapshot_ids:[],removed_chunks:0,removed_assertions:0,removed_entities:0};
  if(deleted&&path.startsWith('/documents?'))return {items:[pump]};
  return route(path);
 });
 await openLeave();
 fireEvent.click(screen.getByRole('button',{name:'More actions for leave'}));
 fireEvent.click(screen.getByRole('menuitem',{name:'Delete document'}));
 const dialog=screen.getByRole('dialog',{name:'Delete Leave policy?'});
 fireEvent.change(within(dialog).getByLabelText('Type leave to confirm'),{target:{value:'leave'}});
 fireEvent.click(within(dialog).getByRole('button',{name:'Delete document'}));
 await waitFor(()=>expect(within(screen.getByRole('listbox',{name:'Documents'})).getByRole('option',{name:/pump/})).toHaveAttribute('aria-selected','true'));
 expect(within(screen.getByRole('listbox',{name:'Documents'})).queryByRole('option',{name:/Leave policy/})).not.toBeInTheDocument();
 expect(after.filter(path=>path.startsWith('/document-versions?')&&path.includes('document_id=leave'))).toEqual([]);
});

it('waits for a newly imported document to exist before asking for its versions',async()=>{
 await openLeave();
 fireEvent.click(screen.getByRole('button',{name:'Add document'}));
 fireEvent.click(screen.getByRole('tab',{name:/Saved previews/}));
 fireEvent.click(await screen.findByRole('button',{name:/Reopen.*original.txt/}));
 fireEvent.change(await screen.findByLabelText('Document ID'),{target:{value:'fresh'}});fireEvent.change(screen.getByLabelText('Version'),{target:{value:'v1'}});
 fireEvent.click(screen.getByLabelText('Allow extraction requests (may incur cost)'));fireEvent.click(screen.getByRole('button',{name:'Import document'}));
 expect(await screen.findByText('fresh is not in the catalogue yet')).toBeInTheDocument();
 const calls=vi.mocked(api.request).mock.calls.map(([path])=>String(path));
 expect(calls.filter(path=>path.startsWith('/document-versions?')&&path.includes('document_id=fresh'))).toEqual([]);
});

it('tracks an import outside the drawer and follows it to the versions of its document',async()=>{
 vi.mocked(api.request).mockImplementation(async path=>path==='/jobs/job-1'?{id:'job-1',kind:'ingest',state:'completed',stage:'completed',result_ref:{kind:'ingestion',id:'job-1'}}:route(path));
 await openLeave();
 fireEvent.click(screen.getByRole('button',{name:'Add document'}));
 fireEvent.click(screen.getByRole('tab',{name:/Saved previews/}));
 fireEvent.click(await screen.findByRole('button',{name:/Reopen.*original.txt/}));
 fireEvent.change(await screen.findByLabelText('Document ID'),{target:{value:'pump'}});fireEvent.change(screen.getByLabelText('Version'),{target:{value:'v2'}});
 fireEvent.click(screen.getByLabelText('Allow extraction requests (may incur cost)'));fireEvent.click(screen.getByRole('button',{name:'Import document'}));
 await waitFor(()=>expect(submit).toHaveBeenCalledWith('/imports',expect.objectContaining({document_id:'pump',version:'v2'})));
 expect(screen.queryByRole('dialog',{name:'Import document'})).not.toBeInTheDocument();
 const follow=await screen.findByRole('button',{name:'Versions for pump'});
 // A completed import clears the reopen marker; a failed one keeps it so the same original can be retried.
 await waitFor(()=>expect(location.search).toBe(''));
 fireEvent.click(follow);
 expect(screen.queryByText('Import pump · v2')).not.toBeInTheDocument();
 expect(within(screen.getByRole('listbox',{name:'Documents'})).getByRole('option',{name:/pump/})).toHaveAttribute('aria-selected','true');
});

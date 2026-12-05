import {render,screen} from '@testing-library/react';
import {it,expect} from 'vitest';
import {EvidencePanel} from './EvidencePanel';
it('links only saved chunk citations and escapes source/model HTML',()=>{
 const {container}=render(<EvidencePanel run={{id:'run',job_id:'job',config_generation:'g',snapshot_id:'snapshot',elapsed_ms:10,result:{question:'Q',status:'ok',tool:'graph',output:'answer',answer:'Supported [known-id] [unknown-id] <script>window.bad=true</script>',chunks:[{chunk_id:'known-id',text:'<img src=x onerror=bad()>',rank:1,sources:[]}]}}}/>);
 expect(screen.getByRole('button',{name:'[known-id]'})).toBeInTheDocument();
 expect(screen.queryByRole('button',{name:'[unknown-id]'})).not.toBeInTheDocument();
 expect(container.textContent).toContain('[unknown-id]');
 expect(container.querySelector('script')).toBeNull();expect(container.querySelector('img')).toBeNull();
});

import {act,fireEvent} from '@testing-library/react';
import {vi} from 'vitest';
import {api} from '../../api';
vi.mock('../../api',()=>({api:{request:vi.fn()}}));
it('ignores a source response after selecting a different chunk',async()=>{
 let finish:(value:unknown)=>void=()=>{};
 vi.mocked(api.request).mockImplementation(()=>new Promise(resolve=>{finish=resolve}));
 const source={occurrence_id:'o1',document_id:'doc',version:'v1',input_index:0,source:{}};
 render(<EvidencePanel run={{id:'run-race',job_id:'job',config_generation:'g',snapshot_id:'s',elapsed_ms:1,result:{question:'Q',status:'ok',tool:'graph',output:'chunks',chunks:[{chunk_id:'a',text:'First chunk',rank:1,sources:[source]},{chunk_id:'b',text:'Second chunk',rank:2,sources:[]}]}}}/>);
 fireEvent.click(screen.getByRole('button',{name:'doc · v1 · input 0'}));
 fireEvent.click(screen.getByRole('button',{name:'Chunk 2'}));
 await act(async()=>{finish({text:'First chunk',source,upload_id:'u1',page_number:9,source_start:0,source_end:11})});
 expect(screen.queryByRole('heading',{name:'Verified source'})).not.toBeInTheDocument();
 expect(screen.getByText('Second chunk',{exact:true})).toBeInTheDocument();
});

import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import {vi,it,expect} from 'vitest';
import {Playground} from './index';
import {api,submit} from '../../api';
vi.mock('../../api',()=>({api:{request:vi.fn()},submit:vi.fn()}));
it('opening history and changing form scope never reruns or rewrites the saved answer',async()=>{
 const run={id:'saved-run',job_id:'job',config_generation:'g',snapshot_id:'historical-snapshot',elapsed_ms:50,result:{question:'Old question',status:'ok',tool:'graph',output:'answer',answer:'Saved answer',chunks:[]}};
 vi.mocked(api.request).mockImplementation(async path=>path.startsWith('/snapshots')?{items:[{snapshot_id:'new-snapshot',versions:{doc:'v2'}}]}:path==='/queries/saved-run'?run:{items:[run]});
 render(<Playground ready/>);
 await screen.findByRole('button',{name:'Open saved run saved-run'});
 fireEvent.click(screen.getByRole('button',{name:'Open saved run saved-run'}));
 await screen.findByText('Saved answer',{exact:true});
 fireEvent.change(screen.getByLabelText('Query snapshot'),{target:{value:'new-snapshot'}});
 expect(screen.getByText('historical-snapshot',{exact:true})).toBeInTheDocument();
 expect(screen.getByText('Saved answer',{exact:true})).toBeInTheDocument();
 expect(submit).not.toHaveBeenCalled();
});
it('can select snapshots beyond the first page',async()=>{
 history.replaceState(null,'','/');
 vi.mocked(api.request).mockImplementation(async path=>path.startsWith('/snapshots')?{items:Array.from({length:50},(_,i)=>({snapshot_id:'snapshot-'+i,versions:{}}))}:{items:[]});
 render(<Playground ready/>);await screen.findByRole('option',{name:/snapshot-0/});
 fireEvent.click(screen.getByRole('button',{name:'Next snapshots'}));
 await waitFor(()=>expect(api.request).toHaveBeenCalledWith('/snapshots?limit=50&offset=50'));
});

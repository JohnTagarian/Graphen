import {render,screen,fireEvent} from '@testing-library/react';
import {vi,it,expect} from 'vitest';
import {App} from './App';
// The Explorer's WebGL canvas is unrelated to this flow and cannot load in jsdom.
vi.mock('./features/explore/GraphExplorer',()=>({GraphExplorer:()=>null}));
it('lets the user resolve an unconfirmed submission and open its accepted job',async()=>{
 sessionStorage.clear();history.replaceState(null,'','/#Overview');
 sessionStorage.setItem('pending:/queries',JSON.stringify({key:'00000000-0000-4000-8000-000000000001',path:'/queries',method:'POST',body:{question:'original question'},action:'/queries'}));
 vi.stubGlobal('fetch',vi.fn(async(url:string)=>new Response(JSON.stringify(url.endsWith('/session')?{csrf_token:'token'}:url.includes('/submissions/')?{job_id:'accepted-job',state:'completed',poll_url:'/api/v1/jobs/accepted-job'}:{workspace_id:'w',name:'HR',setup_state:'ready',checks:[],worker_alive:true}),{status:200})));
 render(<App/>);await screen.findByRole('heading',{name:'Unconfirmed requests'});fireEvent.click(screen.getByRole('button',{name:'Check accepted job'}));
 const link=await screen.findByRole('link',{name:'Open accepted job'});expect(link).toHaveAttribute('href','?job=accepted-job#Activity');expect(sessionStorage.getItem('pending:/queries')).toBeNull();vi.unstubAllGlobals();
});

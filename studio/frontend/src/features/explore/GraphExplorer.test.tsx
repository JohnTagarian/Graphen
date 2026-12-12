import {act,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {it,expect,vi} from 'vitest';
import {api} from '../../api';
import {GraphExplorer} from './GraphExplorer';

vi.mock('../../api',()=>({api:{request:vi.fn()}}));
const stats = {entities:82,assertions:103,chunks:3,documents:1,occurrences:4,
  entity_types:[{name:'Company',count:82}],relations:[{name:'OWNS',count:103}]};
const focus = {name:'Alpha',type:'Company'};
const neighbor = {name:'B & C',type:'Company'};
const edge = {head:focus.name,head_type:focus.type,tail:neighbor.name,tail_type:neighbor.type,
  relation:'OWNS',document_id:'D&1',version:'v+2',input_index:0,evidence_quote:'First quote'};
const graph = {items:[focus],total:1,focus,edges:[edge],edge_total:1};
const empty = {items:[],total:0,focus:null,edges:[],edge_total:0};

function open(read:(query:URLSearchParams)=>unknown) {
  vi.mocked(api.request).mockReset().mockImplementation(async path=>{
    if (path.startsWith('/snapshots?')) return {items:[{snapshot_id:'saved'}]};
    if (path.startsWith('/graph/statistics')) return stats;
    return read(new URLSearchParams(path.split('?')[1]));
  });
  render(<GraphExplorer/>);
}

it('keeps source occurrences separate and walks an edge in both directions',async()=>{
  open(query=>({...graph,focus:query.get('name')===neighbor.name?neighbor:focus,
    edges:[edge,{...edge,input_index:5}],edge_total:43}));
  const links = await screen.findAllByRole('link');
  expect(links).toHaveLength(2);
  expect(links[0]).toHaveTextContent('Chunk 1');
  expect(links[0]).toHaveAttribute('href','#Inspector?document_id=D%261&version=v%2B2&index=0');
  expect(links[1]).toHaveAttribute('href','#Inspector?document_id=D%261&version=v%2B2&index=5');
  expect(screen.getByText(/Only the first 2/)).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:'Explore B & C · Company'}));
  await screen.findByRole('button',{name:'Explore Alpha · Company'});
  await waitFor(()=>expect(screen.getByRole('heading',{name:'B & C · Company'})).toHaveFocus());
  expect(api.request).toHaveBeenCalledWith(expect.stringContaining('name=B+%26+C&kind=Company'),expect.anything());
});

it('combines search, paging and filters without recalculating whole snapshot counts',async()=>{
  open(query=>query.get('offset')==='20'?{...graph,focus:neighbor,items:[neighbor],total:21,edges:[],edge_total:0}:{...graph,total:21});
  await screen.findByText('First quote');
  fireEvent.change(screen.getByLabelText('Entity type'),{target:{value:'Company'}});
  fireEvent.change(screen.getByLabelText('Relation'),{target:{value:'OWNS'}});
  fireEvent.change(screen.getByRole('searchbox'),{target:{value:'A & B'}});
  fireEvent.click(screen.getByRole('button',{name:'Search'}));
  fireEvent.click(await screen.findByRole('button',{name:'Next entities'}));
  await screen.findByText(/No assertions match/);
  expect(api.request).toHaveBeenCalledWith('/graph/explore?q=A+%26+B&entity_type=Company&relation=OWNS&limit=20&offset=20',expect.anything());
  expect(vi.mocked(api.request).mock.calls.filter(([path])=>path.includes('statistics'))).toHaveLength(1);
  expect(screen.getByText('82',{selector:'dd'})).toBeVisible();
});

it('drops late responses from a previous snapshot and resets search',async()=>{
  let release!:(value:typeof graph)=>void;
  const slow = new Promise<typeof graph>(resolve=>{release=resolve});
  open(query=>query.has('snapshot_id')?empty:slow);
  await screen.findByRole('option',{name:'saved'});
  fireEvent.change(screen.getByRole('searchbox'),{target:{value:'Alpha'}});
  fireEvent.change(screen.getByLabelText('Snapshot'),{target:{value:'saved'}});
  await screen.findByText(/No entities in/);
  await act(async()=>{release(graph);await slow});
  expect(screen.queryByText('First quote')).toBeNull();
  expect(screen.getByRole('searchbox')).toHaveValue('');
  expect(api.request).toHaveBeenCalledWith('/graph/statistics?snapshot_id=saved',expect.anything());
});

it('recovers after a read failure and displays an isolated focus',async()=>{
  let failed=false;
  open(()=>{
    if (!failed) {failed=true;throw new Error('Offline')}
    return {...graph,edges:[],edge_total:0};
  });
  expect(await screen.findByRole('alert')).toHaveTextContent('Offline');
  fireEvent.click(screen.getByRole('button',{name:'Retry'}));
  await waitFor(()=>expect(screen.getByText(/no connections/)).toBeVisible());
});

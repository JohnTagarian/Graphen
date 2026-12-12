import {act, fireEvent, render, screen} from '@testing-library/react';
import {beforeEach, expect, it, vi} from 'vitest';
import {api} from '../../api';
import {Inspector} from './Inspector';

const docs = {items:[{document_id:'A+B', current_version:'new'}]};
const versions = {items:[{version:'old',status:'ready'}, {version:'new',status:'ready'}, {version:'bad',status:'failed'}]};
const chunk = {
  chunk_id:'shared', input_index:0, text:'🌏 Ada met Ada',
  entities:[{name:'Ada', type:'Person', evidence_quote:'Ada', evidence_start:10, evidence_end:13}],
  assertions:[{head:'Ada', relation:'MET', tail:'Ada', evidence_quote:'Ada met Ada', evidence_start:2, evidence_end:13}]
};
function catalog(inspect:(params:URLSearchParams)=>Promise<unknown>) {
  vi.spyOn(api,'request').mockImplementation(async path => {
    if (path.startsWith('/documents?')) return docs;
    if (path.startsWith('/document-versions?')) return versions;
    expect(path).toMatch(/^\/documents\/inspect\?/);
    return inspect(new URLSearchParams(path.split('?')[1]));
  });
}
beforeEach(()=>{
  vi.restoreAllMocks();
  history.replaceState(null,'','/#Inspector');
});

it('opens the linked historical occurrence and verifies Python character offsets', async ()=>{
  history.replaceState(null,'','/#Inspector?document_id=A%2BB&version=old&index=21');
  catalog(async params=>{
    expect(params.get('document_id')).toBe('A+B');
    expect(params.get('version')).toBe('old');
    expect(params.get('offset')).toBe('20');
    return {total:22,items:[{...chunk,input_index:20},{...chunk,input_index:21}]};
  });
  const {container}=render(<Inspector/>);
  expect(await screen.findByRole('heading',{name:'Chunk 22'})).toBeVisible();
  expect(container.querySelector('mark')).toHaveTextContent('Ada met Ada');
  fireEvent.click(screen.getByRole('button',{name:/Ada.*Person/}));
  expect(container.querySelector('mark')?.previousSibling?.textContent).toBe('🌏 Ada met ');
  fireEvent.click(screen.getByRole('button',{name:/Chunk 21/}));
  expect(screen.getByRole('heading',{name:'Chunk 21'})).toBeVisible();
});

it('defaults to current, hides failed versions and ignores a stale chunk response',async()=>{
  let resolve!: (data:unknown)=>void;
  const pending=new Promise(res=>{resolve=res});
  catalog(async params=>params.get('version')==='new'?pending:{items:[{...chunk,text:'Old source',entities:[],assertions:[]}],total:1});
  render(<Inspector/>);
  await screen.findByRole('option',{name:/old/});
  expect(screen.queryByRole('option',{name:'bad'})).toBeNull();
  fireEvent.change(screen.getByLabelText('Version'),{target:{value:'old'}});
  expect(await screen.findByText('Old source',{selector:'p'})).toBeVisible();
  await act(async()=>resolve({items:[chunk],total:1}));
  expect(screen.getByText('Old source',{selector:'p'})).toBeVisible();
});

it('pages between occurrences and leaves ambiguous evidence unmarked',async()=>{
  catalog(async params=>{
    const offset=Number(params.get('offset'));
    return {items:[{...chunk,input_index:offset,assertions:[],entities:[{...chunk.entities[0],evidence_start:0}]}],total:11};
  });
  const {container}=render(<Inspector/>);
  fireEvent.click(await screen.findByRole('button',{name:'Next chunks'}));
  expect(await screen.findByRole('heading',{name:'Chunk 11'})).toBeVisible();
  expect(container.querySelector('mark')).toBeNull();
  expect(screen.getByRole('button',{name:'Next chunks'})).toBeDisabled();
});

it('recovers from an invalid index without querying an unintended occurrence',async()=>{
  history.replaceState(null,'','/#Inspector?document_id=A%2BB&version=old&index=-1');
  const inspect=vi.fn(async()=>({items:[chunk],total:1}));
  catalog(inspect);
  render(<Inspector/>);
  expect(await screen.findByRole('alert')).toHaveTextContent('Invalid chunk index');
  expect(inspect).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'Open first chunk'}));
  expect(await screen.findByRole('heading',{name:'Chunk 1'})).toBeVisible();
});

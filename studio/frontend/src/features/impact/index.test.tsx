import {render,screen} from '@testing-library/react';
import {it,expect} from 'vitest';
import {ReportView} from './index';
it('shows independent evidence/text/uncertainty/errors instead of one impact flag',()=>{
 render(<ReportView report={{id:'report',state:'partial',question_set_id:'hr',question_set_revision:1,before_snapshot:'before',after_snapshot:'after',counters:{errors:1,uncertain:1},questions:[{id:'q1',text:'Q1'},{id:'q2',text:'Q2'}],items:[{question:{id:'q1',text:'Q1'},execution_status:'ok',evidence_changed:true,ranking_changed:false,answer_text_changed:false,availability_transition:'ok_to_ok',semantic_change:'uncertain',semantic_reason:'Insufficient context',before:null,after:null},{question:{id:'q2',text:'Q2'},execution_status:'error',semantic_change:'not_evaluated',before_error:'Provider unavailable',before:null,after:null}]}}/>);
 expect(screen.getByText('partial',{exact:true})).toBeInTheDocument();
 expect(screen.getAllByText('uncertain',{exact:true}).length).toBeGreaterThan(0);
 expect(screen.getByText('Provider unavailable')).toBeInTheDocument();
 expect(screen.getByText('Committed results: 2 / 2')).toBeInTheDocument();
 expect(screen.getByRole('columnheader',{name:'EVIDENCE'})).toBeInTheDocument();
 expect(screen.getByRole('columnheader',{name:'ANSWER TEXT'})).toBeInTheDocument();
 expect(screen.getAllByText('No result stored for this side.').length).toBe(4);
});

import {fireEvent,waitFor} from '@testing-library/react';
import {vi} from 'vitest';
import {Impact} from './index';
import {api} from '../../api';
vi.mock('../../api',()=>({api:{request:vi.fn()},submit:vi.fn()}));
it('requires saving edited questions before running the loaded revision',async()=>{
 const set={id:'hr',name:'HR',revision:1,questions:[{id:'q1',text:'Original question'}],options:{tool:'graph',agent:'none',top_k:5}};
 vi.mocked(api.request).mockImplementation(async path=>path.startsWith('/question-sets')?{items:[set]}:path.startsWith('/question-set?')?set:path.startsWith('/snapshots')?{items:[{snapshot_id:'before',versions:{}},{snapshot_id:'after',versions:{doc:'v1'}}]}:{items:[]});
 render(<Impact ready/>);
 await waitFor(()=>expect(screen.getByRole('option',{name:'HR · revision 1'})).toBeInTheDocument());
 fireEvent.change(screen.getByLabelText(/Load question set/),{target:{value:'hr'}});
 await screen.findByDisplayValue('Original question');
 fireEvent.change(screen.getByLabelText(/Before snapshot/),{target:{value:'before'}});fireEvent.change(screen.getByLabelText(/After snapshot/),{target:{value:'after'}});
 fireEvent.click(screen.getByLabelText('Allow report queries and comparisons (may incur cost)'));
 expect(screen.getByRole('button',{name:'Run impact report'})).toBeEnabled();
 fireEvent.change(screen.getByLabelText('Question 1 text'),{target:{value:'Unsaved change'}});
 expect(screen.getByRole('button',{name:'Run impact report'})).toBeDisabled();
});
it('can page to older sets and reports',async()=>{
 vi.mocked(api.request).mockImplementation(async path=>path.startsWith('/question-sets')?{items:Array.from({length:50},(_,i)=>({id:'s'+i,name:'Set '+i,revision:1,questions:[],options:{tool:'graph',agent:'none',top_k:5}}))}:path.startsWith('/reports?')?{items:Array.from({length:50},(_,i)=>({id:'r'+i,state:'complete',question_set_id:'s',question_set_revision:1}))}:{items:[]});
 render(<Impact ready/>);await screen.findByRole('option',{name:'Set 0 · revision 1'});
 fireEvent.click(screen.getByRole('button',{name:'Next sets'}));
 await waitFor(()=>expect(api.request).toHaveBeenCalledWith('/question-sets?limit=50&offset=50'));
 fireEvent.click(screen.getByRole('button',{name:'Next reports'}));
 await waitFor(()=>expect(api.request).toHaveBeenCalledWith('/reports?limit=50&offset=50'));
});

it('derives the question set ID from its name and offers questions asked in the Playground',async()=>{
 vi.mocked(api.request).mockImplementation(async path=>path.startsWith('/question-sets')?{items:[{id:'hr-checks',name:'HR checks',revision:2,questions:[],options:{tool:'graph',agent:'none',top_k:5}}]}
  :path.startsWith('/queries?')?{items:[{id:'r1',result:{question:'Who approves leave?'}}]}:{items:[]});
 render(<Impact ready/>);
 await screen.findByRole('option',{name:'HR checks · revision 2'});
 const name=screen.getByLabelText('Question set name'),id=screen.getByRole('combobox',{name:'Question set ID'});
 fireEvent.change(name,{target:{value:'Leave Rules 2026'}});
 expect(id).toHaveValue('leave-rules-2026');
 fireEvent.change(name,{target:{value:'HR checks'}});
 expect(id).toHaveValue('hr-checks');
 expect(screen.getByText(/Question set hr-checks already exists/)).toBeInTheDocument();
 expect(id).toHaveAttribute('aria-invalid','true');
 fireEvent.change(id,{target:{value:'custom'}});fireEvent.change(name,{target:{value:'Other'}});
 expect(id).toHaveValue('custom');
 const text=screen.getByRole('combobox',{name:'Question 1 text'});
 fireEvent.focus(text);
 fireEvent.click(await screen.findByRole('option',{name:'Who approves leave?'}));
 expect(text).toHaveValue('Who approves leave?');
 fireEvent.click(screen.getByRole('button',{name:'Add question'}));
 expect(screen.getByLabelText('Question 2 ID')).toHaveValue('q2');
});

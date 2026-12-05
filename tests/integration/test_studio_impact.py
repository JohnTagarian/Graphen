from uuid import uuid4
import pytest
from graphen_sdk import Engine
from graphen_sdk.impact import runner
from graphen_studio.documents import DocumentService
from graphen_studio.jobs import JobService
from graphen_studio.worker import Worker
from .test_studio_version_lifecycle import configured,imported,execute,ModelDoubleAdapter


def prepare(ws,root,monkeypatch):
    store,generation=configured(ws,root,monkeypatch);worker=Worker(store,ModelDoubleAdapter);documents=DocumentService(store)
    imported(documents,generation,'v1');assert execute(worker,store).state=='completed'
    ws.engine.activate_document('pump','v1',expected_current=None);before=ws.engine.snapshot().snapshot_id
    imported(documents,generation,'v2',b'P7 uses steel.');assert execute(worker,store).state=='completed'
    ws.engine.activate_document('pump','v2',expected_current='v1');after=ws.engine.snapshot().snapshot_id
    payload=dict(operation='create',id='hr',name='HR',questions=[dict(id='q0',text='Question 0'),dict(id='q1',text='Question 1')],options=dict(tool='graph',agent='none',top_k=2))
    first=JobService(store).enqueue('question_set_write',payload,generation.id,str(uuid4()));assert execute(worker,store).state=='completed'
    return store,generation,worker,dict(question_set_id='hr',question_set_revision=1,before_snapshot=before,after_snapshot=after),first


def close(worker):
    if worker.adapter:worker.adapter.close()


def test_pins_revision_snapshots_and_publishes_id_before_queries(neo4j_workspace,tmp_path,monkeypatch):
    ws=neo4j_workspace;store,generation,worker,payload,first=prepare(ws,tmp_path,monkeypatch)
    ref=JobService(store).enqueue('report',payload,generation.id,str(uuid4()));original=runner.query_snapshot;calls=[]
    def query(engine,question,*,view,**options):
        linked=store.jobs.get(ref.job_id)
        assert linked.report_id and linked.state=='running'
        if not calls:
            with Engine(ws.config) as reopened:assert reopened.get_report(linked.report_id).items==[]
            engine.replace_question_set('hr',questions=[{'id':'new','text':'Changed set'}],expected_revision=1)
            engine.activate_document('pump','v1',expected_current='v2')
        calls.append(view.snapshot.snapshot_id)
        return original(engine,question,view=view,**options)
    monkeypatch.setattr(runner,'query_snapshot',query)
    try:
        job=execute(worker,store);assert job.state=='completed'
        report=ws.engine.get_report(job.report_id)
        assert report.id==job.result_ref.id and report.state=='complete'
        assert report.question_set_revision==1 and [q.id for q in report.questions]==['q0','q1']
        assert calls==[payload['before_snapshot'],payload['after_snapshot']]*2
        assert all(item.semantic_change=='uncertain' for item in report.items)
        assert ws.engine.get_question_set('hr').revision==2 and ws.engine.snapshot().versions=={'pump':'v1'}
        assert store.files.read_json(f'results/{first.job_id}.json')['revision']==1
        with Engine(ws.config) as reopened:assert reopened.get_report(report.id)==report
    finally:close(worker)


def test_stale_question_set_revision_does_not_override(neo4j_workspace,tmp_path,monkeypatch):
    ws=neo4j_workspace;store,generation,worker,payload,first=prepare(ws,tmp_path,monkeypatch)
    update=dict(operation='replace',id='hr',name='HR',questions=[dict(id='new',text='Updated question')],options=dict(tool='vector',agent='none',top_k=2),expected_revision=1)
    try:
        JobService(store).enqueue('question_set_write',update,generation.id,str(uuid4()));assert execute(worker,store).state=='completed'
        JobService(store).enqueue('question_set_write',update,generation.id,str(uuid4()));job=execute(worker,store)
        assert job.state=='failed' and job.error['code']=='QUESTION_SET_CONFLICT'
        assert ws.engine.get_question_set('hr').revision==2
    finally:close(worker)


@pytest.mark.parametrize('all_failed',[False,True])
def test_partial_and_all_failed_remain_readable_failed_jobs(neo4j_workspace,tmp_path,monkeypatch,all_failed):
    ws=neo4j_workspace;store,generation,worker,payload,_=prepare(ws,tmp_path,monkeypatch);original=runner.query_snapshot
    def query(engine,question,**options):
        if all_failed or question=='Question 1':raise RuntimeError('simulated provider failure')
        return original(engine,question,**options)
    monkeypatch.setattr(runner,'query_snapshot',query)
    try:
        JobService(store).enqueue('report',payload,generation.id,str(uuid4()));job=execute(worker,store)
        assert job.state=='failed' and job.result_ref.id==job.report_id
        report=ws.engine.get_report(job.report_id)
        assert report.state==('failed' if all_failed else 'partial')
        assert report.counters['errors']==(2 if all_failed else 1) and len(report.items)==2
    finally:close(worker)


def test_interrupted_report_readable_and_explicit_retry_is_new_execution(neo4j_workspace,tmp_path,monkeypatch):
    ws=neo4j_workspace;store,generation,worker,payload,_=prepare(ws,tmp_path,monkeypatch);original=runner.query_snapshot;calls=[]
    def interrupted(*args,**kwargs):
        if len(calls)==2:raise KeyboardInterrupt('simulated worker death')
        calls.append(1);return original(*args,**kwargs)
    monkeypatch.setattr(runner,'query_snapshot',interrupted)
    ref=JobService(store).enqueue('report',payload,generation.id,str(uuid4()));job=store.jobs.claim_next()
    try:
        with pytest.raises(KeyboardInterrupt):worker.execute(job)
        store.jobs.interrupt_pending();old=store.jobs.get(ref.job_id)
        report=ws.engine.get_report(old.report_id);assert report.state=='running' and len(report.items)==1
        assert worker.reconcile(old).domain_state=='running' and store.jobs.get(old.id).state=='interrupted'
        monkeypatch.setattr(runner,'query_snapshot',original)
        JobService(store).enqueue('report',payload,generation.id,str(uuid4()),retry_of=old.id);fresh=execute(worker,store)
        assert fresh.state=='completed' and fresh.report_id!=old.report_id
        assert ws.engine.get_report(old.report_id)==report
    finally:close(worker)


def test_same_answer_different_evidence_flags_are_independent(neo4j_workspace,tmp_path,monkeypatch):
    ws=neo4j_workspace;store,generation,worker,payload,_=prepare(ws,tmp_path,monkeypatch);original=runner.query_snapshot
    monkeypatch.setattr(runner,'query_snapshot',lambda *a,**k:original(*a,**k).model_copy(update={'answer':'Constant answer'}))
    try:
        JobService(store).enqueue('report',payload,generation.id,str(uuid4()));job=execute(worker,store)
        report=ws.engine.get_report(job.report_id)
        assert job.state=='completed'
        assert all(item.evidence_changed and not item.answer_text_changed and item.semantic_change=='equivalent' for item in report.items)
    finally:close(worker)


def test_edit_preserves_frozen_retrieval_fields_not_exposed_in_gui(neo4j_workspace,tmp_path,monkeypatch):
    from graphen_sdk import QueryOptions
    ws=neo4j_workspace;store,generation,worker,payload,_=prepare(ws,tmp_path,monkeypatch)
    custom=ws.config.retrieval.model_copy(update={'graph':ws.config.retrieval.graph.model_copy(update={'damping':0.7})})
    ws.engine.create_question_set('custom',questions=[{'id':'q','text':'Question'}],options=QueryOptions(tool='graph',agent='none',top_k=2,retrieval=custom))
    update=dict(operation='replace',id='custom',name='Custom',questions=[dict(id='q',text='Changed question')],options=dict(tool='vector',agent='none',top_k=2),expected_revision=1)
    try:
        JobService(store).enqueue('question_set_write',update,generation.id,str(uuid4()));assert execute(worker,store).state=='completed'
        assert ws.engine.get_question_set('custom').options.retrieval.graph.damping==0.7
    finally:close(worker)

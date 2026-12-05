from types import SimpleNamespace
import threading
from uuid import uuid4
import pytest
from fastapi.testclient import TestClient
from graphen_sdk import ReportObserverError,ReportPersistenceError
from graphen_studio.api.app import create_app
from graphen_studio.reports import ReportService
from graphen_studio.models import StudioError
from graphen_studio.jobs import JobService
from graphen_studio.worker import Worker
from test_import_jobs import ready


class ReportAdapter:
    def __init__(self,config=None,state='complete',failure=None):self.config=config;self.state=state;self.failure=failure;self.calls=[]
    def catalog(self,operation,**kwargs):
        return SimpleNamespace(questions=[SimpleNamespace(id='q1',text='Question')],options=SimpleNamespace(agent='none',top_k=5))
    def report(self,**kwargs):
        self.calls.append(kwargs)
        kwargs['on_created']('durable-report')
        if self.failure:raise self.failure('durable-report','test persistence failure')
        return SimpleNamespace(id='durable-report',state=self.state)
    def close(self):pass


def report_job(store,generation):
    ref=JobService(store).enqueue('report',dict(question_set_id='hr',question_set_revision=1,before_snapshot='before',after_snapshot='after'),generation.id,str(uuid4()))
    return store.jobs.claim_next()


@pytest.mark.parametrize('report_state,job_state',[('complete','completed'),('partial','failed'),('failed','failed')])
def test_report_state_independent_and_id_linked_before_questions(tmp_path,report_state,job_state):
    documents,_,generation,_=ready(tmp_path);job=report_job(documents.store,generation)
    adapter=ReportAdapter(state=report_state)
    original=adapter.report
    def call(**kwargs):
        observer=kwargs['on_created']
        def check(report_id):
            observer(report_id)
            assert documents.store.jobs.get(job.id).report_id=='durable-report'
            assert documents.store.jobs.get(job.id).state=='running'
        return original(**{**kwargs,'on_created':check})
    adapter.report=call
    outcome=ReportService(documents.store,adapter).job_handler(job,adapter)
    documents.store.jobs.finish(job.id,outcome.result_ref,outcome.state,outcome.error)
    assert documents.store.jobs.get(job.id).state==job_state
    assert outcome.result_ref.id=='durable-report'
    assert adapter.calls[0]['question_set_revision']==1 and adapter.calls[0]['before_snapshot']=='before' and adapter.calls[0]['after_snapshot']=='after'


@pytest.mark.parametrize('failure',[ReportObserverError,ReportPersistenceError])
def test_known_report_id_survives_observer_or_persistence_failure(tmp_path,failure):
    documents,_,generation,_=ready(tmp_path);job=report_job(documents.store,generation)
    adapter=ReportAdapter(failure=failure)
    outcome=ReportService(documents.store,adapter).job_handler(job,adapter)
    assert outcome.state=='failed' and outcome.result_ref.id=='durable-report'
    assert documents.store.jobs.get(job.id).report_id=='durable-report'
    assert 'test persistence failure' not in str(outcome.error)


def test_101_question_set_rejected_before_enqueue(tmp_path):
    from test_worker import fake_adapter
    documents,_,generation,_=ready(tmp_path)
    with TestClient(create_app(tmp_path,adapter_factory=fake_adapter),base_url='http://127.0.0.1:17300') as client:
        csrf=client.get('/api/v1/session').json()['csrf_token'];headers={'Origin':'http://127.0.0.1:17300','X-CSRF-Token':csrf,'Idempotency-Key':str(uuid4())}
        response=client.post('/api/v1/question-sets',json=dict(id='hr',name='HR',questions=[dict(id=str(i),text='Question') for i in range(101)],options=dict(tool='graph',agent='none',top_k=5)),headers=headers)
        assert response.status_code==422 and documents.store.jobs.count_pending()==0


def test_unsupported_external_agent_never_silently_coerced(tmp_path):
    documents,_,generation,_=ready(tmp_path);job=report_job(documents.store,generation)
    adapter=ReportAdapter();adapter.catalog=lambda *a,**k:SimpleNamespace(questions=[SimpleNamespace(id='q',text='Q')],options=SimpleNamespace(agent='deepagent',top_k=5))
    with pytest.raises(StudioError):ReportService(documents.store,adapter).run_report(job)
    assert adapter.calls==[]


class BlockingReportAdapter(ReportAdapter):
    def report(self,**kwargs):
        import time
        kwargs['on_created']('blocked-report')
        time.sleep(3)
        return SimpleNamespace(id='blocked-report',state='complete')


def blocking_report_factory(config):return BlockingReportAdapter(config)


def test_blocked_report_keeps_queued_query_and_status_visible(tmp_path):
    import time
    documents,_,generation,_=ready(tmp_path)
    with TestClient(create_app(tmp_path,adapter_factory=blocking_report_factory),base_url='http://127.0.0.1:17300') as client:
        csrf=client.get('/api/v1/session').json()['csrf_token'];headers={'Origin':'http://127.0.0.1:17300','X-CSRF-Token':csrf}
        response=client.post('/api/v1/reports',json=dict(question_set_id='hr',question_set_revision=1,before_snapshot='before',after_snapshot='after'),headers={**headers,'Idempotency-Key':str(uuid4())})
        assert response.status_code==202
        report=response.json()['job_id'];end=time.monotonic()+10
        while time.monotonic()<end:
            row=client.get('/api/v1/jobs/'+report).json()
            if row['report_id']=='blocked-report':break
            time.sleep(.05)
        else:raise AssertionError('Report did not publish ID')
        query=client.post('/api/v1/queries',json={'question':'Queued behind report','output':'chunks'},headers={**headers,'Idempotency-Key':str(uuid4())})
        assert query.status_code==202
        assert client.get('/api/v1/jobs/'+query.json()['job_id']).json()['state']=='queued'
        start=time.monotonic();assert client.get('/api/v1/status').status_code==200;assert time.monotonic()-start<1


def test_uncommitted_creation_id_is_not_presented_as_a_durable_report(tmp_path):
    from graphen_sdk import ReportNotFound
    documents,_,generation,_=ready(tmp_path);job=report_job(documents.store,generation)
    class NotCreated(ReportAdapter):
        def report(self,**kwargs):raise ReportPersistenceError('unconfirmed-id','create failed')
        def catalog(self,operation,**kwargs):
            if operation=='get_report':raise ReportNotFound('not stored')
            return super().catalog(operation,**kwargs)
    outcome=ReportService(documents.store,NotCreated()).job_handler(job,NotCreated())
    assert outcome.state=='failed' and outcome.result_ref is None
    assert documents.store.jobs.get(job.id).report_id is None

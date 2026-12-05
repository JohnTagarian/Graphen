from io import BytesIO
from uuid import uuid4
import pytest
from graphen_sdk import CorpusSnapshot
from graphen_sdk.retrieval.models import RetrievalResult,RetrievedChunk
from graphen_sdk.versioning.models import EvidenceSource
from graphen_studio.queries import QueryService
from graphen_studio.jobs import JobService
from graphen_studio.worker import Worker
from graphen_studio.storage import StudioStore
from graphen_studio.models import StudioError
from test_import_jobs import ready


class QueryAdapter:
    def __init__(self,result=None):self.current='snapshot-at-execution';self.calls=[];self.result=result;self.snapshot_calls=0
    def capture_snapshot(self):self.snapshot_calls+=1;return CorpusSnapshot(snapshot_id=self.current)
    def query(self,question,**options):
        self.calls.append(options)
        return self.result or RetrievalResult(status='no_evidence',question=question,tool=options['tool'],agent='none',output=options['output'],chunks=[],snapshot_id=options['snapshot_id'],corpus_revision=0)


def query_job(store,generation,snapshot=None):
    ref=JobService(store).enqueue('query',dict(question='What changed?',tool='graph',output='answer',top_k=5,snapshot_id=snapshot),generation.id,str(uuid4()))
    return store.jobs.claim_next()


@pytest.mark.parametrize('snapshot',[None,'explicit-snapshot'])
def test_snapshot_pinned_at_worker_start_and_no_evidence_completes(tmp_path,snapshot):
    service,_,generation,_=ready(tmp_path)
    job=query_job(service.store,generation,snapshot)
    adapter=QueryAdapter();query=QueryService(service.store,adapter)
    run=query.execute(job)
    expected=snapshot or 'snapshot-at-execution'
    assert run.snapshot_id==expected and adapter.calls[0]['snapshot_id']==expected
    assert adapter.snapshot_calls==(0 if snapshot else 1)
    assert service.store.jobs.get(job.id).state=='completed'
    reopened=QueryService(StudioStore(tmp_path),None)
    assert reopened.get_run(run.id)==run
    adapter.current='different-current'
    assert reopened.list_runs()[0].snapshot_id==expected
    assert run.elapsed_ms>=0 and run.result['status']=='no_evidence'


def test_provider_error_fails_job_without_saved_answer(tmp_path):
    service,_,generation,_=ready(tmp_path)
    class Broken(QueryAdapter):
        def query(self,*args,**kwargs):raise RuntimeError('private provider detail')
        def close(self):pass
    job=query_job(service.store,generation)
    worker=Worker(service.store,lambda config:Broken())
    worker.execute(job)
    assert service.store.jobs.get(job.id).state=='failed'
    assert QueryService(service.store,None).list_runs()==[]
    assert 'private provider detail' not in service.store.jobs.get(job.id).model_dump_json()


def test_shared_artifact_sources_resolve_separately_and_missing_original_keeps_text(tmp_path):
    from test_document_preparation import pdf
    service,_,generation,_=ready(tmp_path)
    sources=[];uploads=[]
    for name,pages,doc in [('first.pdf',['Shared policy',None],'doc-a'),('second.pdf',[None,'Shared policy'],'doc-b')]:
        upload=service.upload(BytesIO(pdf(pages)),name);manifest=service.prepare(upload.id);uploads.append(upload)
        service.submit_import(dict(manifest_id=manifest.manifest_id,document_id=doc,version='v1',config_generation=generation.id,acknowledged_warning_ids=[w['id'] for w in manifest.warnings]),str(uuid4()))
        sources.append(EvidenceSource(occurrence_id=str(uuid4()),document_id=doc,version='v1',input_index=0,source=service.source(manifest.manifest_id)))
    service.store.jobs.interrupt_pending()
    untrusted=sources[0].model_copy(update={'occurrence_id':'untrusted-occurrence','source':{**sources[0].source,'file_sha256':'wrong-hash'}})
    sources.append(untrusted)
    result=RetrievalResult(status='ok',question='Policy?',tool='graph',agent='none',output='answer',chunks=[RetrievedChunk(chunk_id='shared-chunk',text='Shared policy',rank=1,sources=sources)],answer='Shared policy [shared-chunk]',snapshot_id='saved-snapshot',corpus_revision=1)
    query=QueryService(service.store,QueryAdapter(result));run=query.execute(query_job(service.store,generation,'saved-snapshot'))
    first=query.resolve_source(run.id,'shared-chunk',sources[0].occurrence_id)
    second=query.resolve_source(run.id,'shared-chunk',sources[1].occurrence_id)
    assert (first.page_number,second.page_number)==(1,2)
    assert (first.upload_id,second.upload_id)==(uploads[0].id,uploads[1].id)
    assert first.text=='Shared policy' and first.source_start==0 and first.source_end==13
    unmapped=query.resolve_source(run.id,'shared-chunk','untrusted-occurrence')
    assert unmapped.text=='Shared policy' and unmapped.upload_id is None and unmapped.page_number is None and unmapped.source_start is None
    (service.store.root/uploads[0].relative_path).unlink()
    assert query.resolve_source(run.id,'shared-chunk',sources[0].occurrence_id).text=='Shared policy'
    with pytest.raises(StudioError):query.resolve_source(run.id,'invented-chunk',sources[0].occurrence_id)
    # A source with altered hash must retain evidence but never acquire invented page/file mapping.
    saved=query.get_run(run.id)
    assert saved.result['chunks'][0]['sources'][0]['source']['file_sha256']==uploads[0].sha256


def test_question_and_top_k_limits_rejected_before_enqueue(tmp_path):
    from fastapi.testclient import TestClient
    from graphen_studio.api.app import create_app
    from test_worker import fake_adapter
    service,_,generation,_=ready(tmp_path)
    with TestClient(create_app(tmp_path,adapter_factory=fake_adapter),base_url='http://127.0.0.1:17300') as client:
        csrf=client.get('/api/v1/session').json()['csrf_token'];headers={'Origin':'http://127.0.0.1:17300','X-CSRF-Token':csrf,'Idempotency-Key':str(uuid4())}
        for body in [dict(question='x'*20001),dict(question=' '),dict(question='Question',top_k=0),dict(question='Question',top_k=101)]:
            assert client.post('/api/v1/queries',json=body,headers=headers).status_code==422
        assert service.store.jobs.count_pending()==0


def test_query_queued_behind_blocked_provider_is_visible_and_status_responsive(tmp_path):
    import time
    from fastapi.testclient import TestClient
    from graphen_studio.api.app import create_app
    from test_worker import slow_adapter
    service,_,generation,_=ready(tmp_path)
    with TestClient(create_app(tmp_path,adapter_factory=slow_adapter),base_url='http://127.0.0.1:17300') as client:
        csrf=client.get('/api/v1/session').json()['csrf_token'];headers={'Origin':'http://127.0.0.1:17300','X-CSRF-Token':csrf}
        ref=client.post('/api/v1/provider-tests',json={'candidate_id':generation.id},headers={**headers,'Idempotency-Key':str(uuid4())}).json()
        deadline=time.monotonic()+10
        while time.monotonic()<deadline:
            if client.get('/api/v1/jobs/'+ref['job_id']).json()['state']=='running':break
            time.sleep(.05)
        else:raise AssertionError('provider never running')
        query=client.post('/api/v1/queries',json={'question':'Question','output':'chunks'},headers={**headers,'Idempotency-Key':str(uuid4())})
        assert query.status_code==202
        assert client.get('/api/v1/jobs/'+query.json()['job_id']).json()['state']=='queued'
        start=time.monotonic();assert client.get('/api/v1/status').status_code==200;assert time.monotonic()-start<1


def test_wrong_snapshot_result_is_not_saved_as_requested_scope(tmp_path):
    service,_,generation,_=ready(tmp_path)
    result=RetrievalResult(status='no_evidence',question='Question',tool='graph',agent='none',output='chunks',chunks=[],snapshot_id='wrong-snapshot',corpus_revision=0)
    query=QueryService(service.store,QueryAdapter(result))
    with pytest.raises(StudioError) as error:query.execute(query_job(service.store,generation,'requested-snapshot'))
    assert error.value.code=='SNAPSHOT_MISMATCH'
    assert query.list_runs()==[]


def test_crash_before_terminal_commit_keeps_query_row_and_job_atomic(tmp_path,monkeypatch):
    service,_,generation,_=ready(tmp_path)
    job=query_job(service.store,generation)
    def crash(*args,**kwargs):raise KeyboardInterrupt('simulated process death')
    monkeypatch.setattr(service.store.jobs,'finish',crash)
    query=QueryService(service.store,QueryAdapter())
    with pytest.raises(KeyboardInterrupt):query.execute(job)
    assert query.list_runs()==[] and service.store.jobs.get(job.id).state=='running'
    service.store.jobs.interrupt_pending()
    assert service.store.jobs.get(job.id).state=='interrupted'

from uuid import uuid4
import pytest
from graphen_studio.documents import DocumentService
from graphen_studio.jobs import JobService
from graphen_studio.worker import Worker
from graphen_studio.queries import QueryService
from graphen_studio.storage import StudioStore
from .test_studio_version_lifecycle import ModelDoubleAdapter,configured,imported,execute


@pytest.mark.parametrize('tool',['graph','vector'])
def test_saved_historical_query_and_source_survive_current_change(neo4j_workspace,tmp_path,monkeypatch,tool):
    ws=neo4j_workspace;store,generation=configured(ws,tmp_path,monkeypatch)
    service=DocumentService(store);worker=Worker(store,ModelDoubleAdapter)
    try:
        imported(service,generation,'v1');assert execute(worker,store).state=='completed'
        ws.engine.activate_document('pump','v1',expected_current=None)
        before=ws.engine.snapshot().snapshot_id
        ref=JobService(store).enqueue('query',dict(question='ceramic',tool=tool,output='answer',top_k=1,snapshot_id=before),generation.id,str(uuid4()))
        job=execute(worker,store);assert job.state=='completed'
        query=QueryService(store,None);run=query.get_run(job.result_ref.id)
        assert run.snapshot_id==before and run.result['snapshot_id']==before
        assert run.result['chunks'][0]['text']=='P7 uses ceramic.'
        source=run.result['chunks'][0]['sources'][0]
        view=query.resolve_source(run.id,run.result['chunks'][0]['chunk_id'],source['occurrence_id'])
        assert view.upload_id and view.source_start==0 and view.page_number is None
        imported(service,generation,'v2',b'P7 uses steel.');assert execute(worker,store).state=='completed'
        ws.engine.activate_document('pump','v2',expected_current='v1')
        assert QueryService(StudioStore(tmp_path),None).get_run(run.id)==run
        # Explicit historical snapshot still has v1; default query resolves current at execution.
        for snapshot,expected in [(before,'P7 uses ceramic.'),(None,'P7 uses steel.')]:
            JobService(store).enqueue('query',dict(question='ceramic',tool=tool,output='chunks',top_k=1,snapshot_id=snapshot),generation.id,str(uuid4()))
            job=execute(worker,store);assert job.state=='completed'
            assert query.get_run(job.result_ref.id).result['chunks'][0]['text']==expected
    finally:
        if worker.adapter:worker.adapter.close()


def test_real_shared_artifact_retains_distinct_originals(neo4j_workspace,tmp_path,monkeypatch):
    from io import BytesIO
    ws=neo4j_workspace;store,generation=configured(ws,tmp_path,monkeypatch)
    documents=DocumentService(store);worker=Worker(store,ModelDoubleAdapter)
    originals=[]
    try:
        for document,name in [('doc-a','first.txt'),('doc-b','second.md')]:
            upload=documents.upload(BytesIO(b'P7 uses ceramic.'),name);originals.append(upload)
            manifest=documents.prepare(upload.id)
            documents.submit_import(dict(manifest_id=manifest.manifest_id,document_id=document,version='v1',config_generation=generation.id,acknowledged_warning_ids=[]),str(uuid4()))
            assert execute(worker,store).state=='completed'
            ws.engine.activate_document(document,'v1',expected_current=None)
        JobService(store).enqueue('query',dict(question='ceramic',tool='graph',output='chunks',top_k=5,snapshot_id=None),generation.id,str(uuid4()))
        job=execute(worker,store);assert job.state=='completed'
        query=QueryService(store,None);run=query.get_run(job.result_ref.id)
        assert len(run.result['chunks'])==1
        chunk=run.result['chunks'][0];assert len(chunk['sources'])==2
        mapped=[query.resolve_source(run.id,chunk['chunk_id'],s['occurrence_id']) for s in chunk['sources']]
        assert {view.upload_id for view in mapped}=={u.id for u in originals}
        assert {view.source['source']['original_name'] for view in mapped}=={'first.txt','second.md'}
        assert all(view.text=='P7 uses ceramic.' and view.source_start==0 for view in mapped)
    finally:
        if worker.adapter:worker.adapter.close()

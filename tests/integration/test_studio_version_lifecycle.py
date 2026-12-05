from io import BytesIO
import json
from unittest.mock import patch
from uuid import uuid4
import pytest
from graphen_studio.bootstrap import bootstrap
from graphen_studio.storage import StudioStore
from graphen_studio.configuration import ConfigurationService
from graphen_studio.documents import DocumentService
from graphen_studio.sdk_adapter import SDKAdapter
from graphen_studio.jobs import JobService
from graphen_studio.worker import Worker
from .support import PumpExtractor,TinyEmbedder


class FixtureModel:
    def bind(self,**kwargs):return self
    def invoke(self,messages):
        from types import SimpleNamespace
        last=messages[-1]
        content=last.get('content','') if isinstance(last,dict) else last[1]
        try:payload=json.loads(content)
        except (ValueError,TypeError):payload={}
        if 'selected_evidence' in payload:
            evidence=payload['selected_evidence']
            answer=' '.join(item['text']+' ['+item['chunk_id']+']' for item in evidence)
            return SimpleNamespace(content=json.dumps({'parts':[],'final_answer':answer}))
        return SimpleNamespace(content=json.dumps({'verdict':'uncertain','reason':'Deterministic test comparison'}))


class ModelDoubleAdapter(SDKAdapter):
    extractor_type=PumpExtractor
    def __init__(self,config):
        super().__init__(config)
        from graphen_sdk.retrieval.encoder import QueryEncoder
        self.engine._query_encoder=QueryEncoder(config.embedding,embedder=TinyEmbedder())
    def validate_embedding(self):pass
    def provider_test(self):pass
    def ingest(self,payload):
        from graphen_sdk.versioning import ingestion
        with patch.object(ingestion,'build_extractor',lambda c:self.extractor_type()),patch.object(ingestion,'SentenceTransformerEmbedder',lambda c:TinyEmbedder()):
            return super().ingest(payload)
    def report(self,*args,**kwargs):
        from graphen_sdk.impact import runner
        with patch.object(runner,'_build_llm',lambda config:FixtureModel()):
            return super().report(*args,**kwargs)
    def query(self,*args,**kwargs):
        from graphen_sdk.retrieval import query
        with patch.object(query,'_build_llm',lambda config:FixtureModel()):
            return super().query(*args,**kwargs)


def configured(ws,root,monkeypatch):
    store=StudioStore(root)
    store.files.write('private/identity.json',json.dumps({'workspace_id':ws.config.workspace_id}).encode())
    store.files.write('private/database-password',ws.config.database_password().encode());bootstrap(root)
    monkeypatch.setenv('GRAPHEN_STUDIO_DATABASE_URI',ws.config.database.uri)
    config=ConfigurationService(store)
    generation=config.create_candidate(dict(name='Test workspace',embedding=ws.config.embedding.model_dump(),llm=dict(provider='openrouter',model='test/model',api_key='test-not-real-key')))
    config.pin_embedding(generation.id,ws.config.embedding.fingerprint);config.promote(generation.id)
    return store,generation


def imported(service,generation,version,text=b'P7 uses ceramic.'):
    upload=service.upload(BytesIO(text),f'pump-{version}.txt');manifest=service.prepare(upload.id)
    return service.submit_import(dict(manifest_id=manifest.manifest_id,document_id='pump',version=version,config_generation=generation.id,acknowledged_warning_ids=[]),str(uuid4()))


def execute(worker,store):
    job=store.jobs.claim_next();assert job is not None
    worker.execute(job);return store.jobs.get(job.id)


def test_studio_real_version_lifecycle_and_stale_cas(neo4j_workspace,tmp_path,monkeypatch):
    ws=neo4j_workspace;store,generation=configured(ws,tmp_path,monkeypatch)
    service=DocumentService(store);worker=Worker(store,ModelDoubleAdapter)
    try:
        first=imported(service,generation,'v1');assert execute(worker,store).state=='completed'
        assert ws.engine.list_documents()[0].current_version is None
        JobService(store).enqueue('activate',dict(document_id='pump',version='v1',expected_current=None),generation.id,str(uuid4()))
        activated=execute(worker,store);assert activated.state=='completed'
        before=ws.engine.snapshot().snapshot_id
        imported(service,generation,'v2',b'P7 uses steel.');assert execute(worker,store).state=='completed'
        assert ws.engine.snapshot().versions=={'pump':'v1'}
        # Read through public SDK with a deterministic encoder: ready v2 must not affect current evidence.
        from types import SimpleNamespace
        ws.engine._query_encoder=SimpleNamespace(encode=lambda text:TinyEmbedder().embed([text])[0])
        result=ws.engine.query('ceramic',output='chunks',top_k=1)
        assert result.chunks and result.chunks[0].text=='P7 uses ceramic.'
        JobService(store).enqueue('activate',dict(document_id='pump',version='v2',expected_current=None),generation.id,str(uuid4()))
        stale=execute(worker,store);assert stale.state=='failed'
        assert ws.engine.snapshot().snapshot_id==before
        JobService(store).enqueue('activate',dict(document_id='pump',version='v2',expected_current='v1'),generation.id,str(uuid4()))
        assert execute(worker,store).state=='completed'
        assert ws.engine.snapshot().versions=={'pump':'v2'}
        # Extraction fails; current stays v2 and failed version cannot be activated.
        class FailingExtractor:
            def extract(self,text):raise RuntimeError('deterministic extraction failure')
        monkeypatch.setattr(ModelDoubleAdapter,'extractor_type',FailingExtractor)
        imported(service,generation,'bad',b'No supported pump evidence.')
        failed=execute(worker,store);assert failed.state=='failed' and failed.result_ref is not None
        assert ws.engine.snapshot().versions=={'pump':'v2'}
    finally:
        if worker.adapter:worker.adapter.close()


def test_crash_after_domain_commit_observed_without_replay(neo4j_workspace,tmp_path,monkeypatch):
    ws=neo4j_workspace;store,generation=configured(ws,tmp_path,monkeypatch)
    service=DocumentService(store);ref=imported(service,generation,'v1')
    worker=Worker(store,ModelDoubleAdapter)
    job=store.jobs.claim_next()
    def crash(*args,**kwargs):raise KeyboardInterrupt('simulated death before SQLite terminal commit')
    monkeypatch.setattr(store.jobs,'finish',crash)
    try:
        with pytest.raises(KeyboardInterrupt):worker.execute(job)
        store.jobs.interrupt_pending()
        observed=worker.reconcile(store.jobs.get(ref.job_id))
        assert observed.can_confirm_domain_success and observed.domain_state=='ready'
        assert store.jobs.get(ref.job_id).state=='interrupted'
        assert store.jobs.claim_next() is None
    finally:
        if worker.adapter:worker.adapter.close()

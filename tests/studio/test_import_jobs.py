from io import BytesIO
from uuid import uuid4
import pytest
from fastapi.testclient import TestClient
from graphen_studio.api.app import create_app
from graphen_studio.bootstrap import bootstrap
from graphen_studio.storage import StudioStore
from graphen_studio.configuration import ConfigurationService
from graphen_studio.documents import DocumentService
from graphen_studio.models import StudioError
from graphen_studio.worker import Worker
from test_configuration import settings


def ready(tmp_path):
    bootstrap(tmp_path);store=StudioStore(tmp_path);config=ConfigurationService(store)
    generation=config.create_candidate(settings());config.pin_embedding(generation.id,config.load(generation.id).embedding.fingerprint);config.promote(generation.id)
    service=DocumentService(store)
    upload=service.upload(BytesIO(b'P7 uses ceramic.'),'pump.txt');manifest=service.prepare(upload.id)
    return service,config,generation,dict(manifest_id=manifest.manifest_id,document_id='pump',version='v1',config_generation=generation.id,acknowledged_warning_ids=[])


def test_catalog_before_setup_does_not_construct_engine(tmp_path):
    from test_worker import fake_adapter
    app=create_app(tmp_path,adapter_factory=fake_adapter)
    app.state.catalog.factory=lambda config:pytest.fail('SDK constructed before configured gate')
    with TestClient(app,base_url='http://127.0.0.1:17300') as client:
        client.get('/api/v1/session')
        for route in ['/documents','/document-versions?document_id=pump','/snapshots']:
            response=client.get('/api/v1'+route)
            assert response.status_code==409 and response.json()['error']['code']=='WORKSPACE_NOT_CONFIGURED'


def test_retry_after_key_only_generation_change_keeps_manifest(tmp_path):
    service,config,first,request=ready(tmp_path)
    key=str(uuid4());ref=service.submit_import(request,key)
    assert service.submit_import(request,key).job_id==ref.job_id
    binding=service.store.import_binding('pump','v1')
    service.store.jobs.interrupt_pending()
    second=config.create_candidate(settings('rotated-key'));config.promote(second.id)
    retry=service.submit_import({**request,'config_generation':second.id},str(uuid4()),retry_of=ref.job_id)
    assert service.store.jobs.get(retry.job_id).config_generation==second.id
    assert service.store.import_binding('pump','v1')==binding
    assert binding.initial_generation==first.id


@pytest.mark.parametrize('change',['model','source','text'])
def test_changed_input_or_pipeline_cannot_overwrite_version(tmp_path,change):
    service,config,generation,request=ready(tmp_path)
    service.submit_import(request,str(uuid4()));service.store.jobs.interrupt_pending()
    if change=='model':
        s=settings();s['llm']['model']='changed/model';new=config.create_candidate(s);config.promote(new.id);request={**request,'config_generation':new.id}
    else:
        text=b'P7 uses steel.' if change=='text' else b'P7 uses ceramic.'
        upload=service.upload(BytesIO(text),'different.txt');manifest=service.prepare(upload.id)
        request={**request,'manifest_id':manifest.manifest_id}
    with pytest.raises(StudioError) as error:service.submit_import(request,str(uuid4()))
    assert error.value.status==409
    assert service.store.jobs.count_pending()==0


def test_import_requires_all_warning_acknowledgements(tmp_path):
    from test_document_preparation import pdf
    service,config,generation,request=ready(tmp_path)
    upload=service.upload(BytesIO(pdf(['P7 uses ceramic.',None])),'mixed.pdf');manifest=service.prepare(upload.id)
    request={**request,'manifest_id':manifest.manifest_id}
    with pytest.raises(StudioError) as error:service.submit_import(request,str(uuid4()))
    assert error.value.code=='WARNINGS_UNACKNOWLEDGED'
    assert service.store.jobs.count_pending()==0


def test_import_reservation_rolls_back_if_queue_is_full(tmp_path):
    from graphen_studio.jobs import JobService
    service,config,generation,request=ready(tmp_path)
    for _ in range(20):JobService(service.store).enqueue('prepare',{'upload_id':'test'},None,str(uuid4()))
    with pytest.raises(StudioError) as error:service.submit_import(request,str(uuid4()))
    assert error.value.status==429
    with pytest.raises(StudioError) as missing:service.store.import_binding('pump','v1')
    assert missing.value.status==404


def test_four_catalog_slots_and_saturation(tmp_path):
    from concurrent.futures import ThreadPoolExecutor
    import threading
    from graphen_studio.catalog import CatalogReader
    service,_,_,_=ready(tmp_path)
    entered=threading.Condition();counter=[0];release=threading.Event()
    class Adapter:
        def __init__(self,config):pass
        def catalog(self,*args,**kwargs):
            with entered:counter[0]+=1;entered.notify_all()
            assert release.wait(5)
            return []
        def close(self):pass
    reader=CatalogReader(service.store,Adapter)
    with ThreadPoolExecutor(4) as pool:
        futures=[pool.submit(reader.read,'list_documents') for _ in range(4)]
        try:
            with entered:assert entered.wait_for(lambda:counter[0]==4,timeout=5)
            with pytest.raises(StudioError) as error:reader.read('list_documents')
            assert error.value.code=='CATALOG_BUSY'
        finally:release.set()
        assert [f.result() for f in futures]==[[]]*4


def test_catalog_close_failure_does_not_leak_slot(tmp_path):
    from graphen_studio.catalog import CatalogReader
    service,_,_,_=ready(tmp_path)
    class Adapter:
        def __init__(self,config):pass
        def catalog(self,*args,**kwargs):return []
        def close(self):raise RuntimeError('close unavailable')
    reader=CatalogReader(service.store,Adapter)
    for _ in range(5):
        with pytest.raises(RuntimeError,match='close unavailable'):reader.read('list_documents')


def test_catalog_hides_stored_provider_error_and_validates_blank_id(tmp_path):
    from test_worker import fake_adapter
    service,_,_,_=ready(tmp_path)
    app=create_app(tmp_path,adapter_factory=fake_adapter)
    class Adapter:
        def __init__(self,config):self.config=config
        def catalog(self,*args,**kwargs):return [{'document_id':'pump','version':'bad','outcomes':[{'error':'provider echoed '+self.config.llm_api_key()}]}]
        def close(self):pass
    app.state.catalog.factory=Adapter
    with TestClient(app,base_url='http://127.0.0.1:17300') as client:
        client.get('/api/v1/session')
        response=client.get('/api/v1/document-versions?document_id=pump')
        assert response.status_code==200 and 'secret-test-value' not in response.text
        assert client.get('/api/v1/document-versions?document_id=%20%20').status_code==422


def test_json_domain_ids_preserve_sdk_identity():
    from graphen_studio.api.schemas import ActivationInput,ImportInput
    activation=ActivationInput(document_id=' pump / Café ',version=' v1 ',expected_current=' v0 ')
    assert activation.document_id==' pump / Café ' and activation.version==' v1 ' and activation.expected_current==' v0 '
    value=ImportInput(manifest_id='m',document_id=' Cafe\u0301 ',version=' v1 ',config_generation='g')
    assert value.document_id==' Café '


def test_chunk_only_config_rejects_import_before_binding(tmp_path):
    service,config,generation,request=ready(tmp_path)
    candidate=config.create_candidate({**settings(),'llm':None});config.promote(candidate.id)
    with pytest.raises(StudioError) as error:service.submit_import({**request,'config_generation':candidate.id},str(uuid4()))
    assert error.value.code=='PROVIDER_NOT_CONFIGURED'
    with pytest.raises(StudioError):service.store.import_binding('pump','v1')

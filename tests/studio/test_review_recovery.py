from io import BytesIO
from uuid import uuid4
import pytest
from fastapi.testclient import TestClient
from graphen_studio.api.app import create_app
from graphen_studio.configuration import ConfigurationService
from graphen_studio.documents import DocumentService
from test_configuration import settings


def client_for(root):
    app=create_app(root)
    client=TestClient(app,base_url='http://127.0.0.1:17300')
    csrf=client.get('/api/v1/session').json()['csrf_token']
    return app.state.store,client,{'Origin':'http://127.0.0.1:17300','X-CSRF-Token':csrf}


def test_saved_preparations_reopen_original_after_new_configuration(tmp_path):
    store,client,headers=client_for(tmp_path)
    service=DocumentService(store)
    upload=service.upload(BytesIO(b'Policy evidence'),'original.txt');manifest=service.prepare(upload.id)
    other=service.upload(BytesIO(b'Policy evidence'),'copy.txt');service.prepare(other.id)
    response=client.get('/api/v1/preparations?limit=1&offset=1')
    assert response.status_code==200
    row=response.json()['items'][0]
    assert row['manifest_id']==manifest.manifest_id and row['name']=='original.txt'
    reopened=client.get('/api/v1/preparations/'+manifest.manifest_id).json()
    assert reopened['name']=='original.txt' and reopened['size']==15
    assert 'chunks_path' not in reopened and 'normalized_pages_path' not in reopened
    assert service.get_manifest(manifest.manifest_id).upload_id==upload.id


def test_pinned_failed_first_setup_exposes_matching_public_candidate(tmp_path):
    store,client,headers=client_for(tmp_path)
    service=ConfigurationService(store)
    original=service.create_candidate(settings())
    # A newer, unrelated candidate must not replace the embedding that was actually pinned.
    other=settings();other['embedding']={**other['embedding'],'model':'different/model'}
    service.create_candidate(other)
    service.pin_embedding(original.id,service.load(original.id).embedding.fingerprint)
    service.check('provider-test:'+original.id,'ready');service.degraded()
    response=client.get('/api/v1/settings')
    assert response.status_code==200
    recovered=response.json()['recovery_candidate']
    assert recovered['candidate_id']==original.id and recovered['provider_tested'] is True
    assert recovered['embedding']==original.public_settings['embedding']
    assert 'secret-test-value' not in response.text
    assert store.installation().active_generation is None


@pytest.mark.parametrize('path,body',[
    ('/queries',{'question':'old question','output':'chunks'}),
    ('/activations',{'document_id':'policy','version':'v1','expected_current':None}),
    ('/snapshots',{'label':'before'}),
    ('/reports',{'question_set_id':'set','question_set_revision':1,'before_snapshot':'a','after_snapshot':'b'}),
    ('/question-sets',{'id':'set','name':'Set','questions':[{'id':'q','text':'question'}]}),
])
def test_identical_transport_retry_after_settings_promotion_returns_original(tmp_path,path,body):
    store,client,headers=client_for(tmp_path)
    service=ConfigurationService(store);old=service.create_candidate(settings())
    service.pin_embedding(old.id,service.load(old.id).embedding.fingerprint);service.promote(old.id)
    key=str(uuid4());headers={**headers,'Idempotency-Key':key}
    first=client.post('/api/v1'+path,json=body,headers=headers)
    assert first.status_code==202
    job=store.jobs.claim_next();store.jobs.finish(job.id,None,'completed')
    new=service.create_candidate(settings('replacement-key'));service.promote(new.id)
    second=client.post('/api/v1'+path,json=body,headers=headers)
    assert second.status_code==202,second.text
    assert second.json()['job_id']==first.json()['job_id']
    assert store.jobs.get(job.id).config_generation==old.id and store.jobs.count_pending()==0
    lookup=client.get('/api/v1/submissions/'+key)
    assert lookup.status_code==200 and lookup.json()['job_id']==job.id

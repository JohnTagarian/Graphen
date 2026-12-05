from io import BytesIO
import zipfile
import yaml
from fastapi.testclient import TestClient
from graphen_studio.developer import DeveloperService
from graphen_studio.api.app import create_app
from test_import_jobs import ready
from test_worker import fake_adapter


def test_config_bundle_is_nonsecret_host_scoped_and_pinned(tmp_path):
    documents,config,generation,_=ready(tmp_path)
    service=DeveloperService(documents.store)
    password=documents.store.files.read('private/database-password')
    data=service.export_config(generation.id,18687,'chosen-snapshot')
    with zipfile.ZipFile(BytesIO(data)) as bundle:
        texts={name:bundle.read(name).decode() for name in bundle.namelist()}
    combined='\n'.join(texts.values())
    assert password.decode() not in combined and config.load(generation.id).llm_api_key() not in combined
    raw=yaml.safe_load(texts['graphen.yaml'])
    assert raw['database']['uri']=='bolt://127.0.0.1:18687'
    assert raw['workspace_id']==documents.store.installation().workspace_id
    assert raw['embedding']==config.load(generation.id).embedding.model_dump()
    assert raw['secrets_file']=='graphen.env' and '/data' not in combined
    assert 'chosen-snapshot' in texts['query_example.py']
    assert documents.store.files.read('private/database-password')==password
    secret=service.export_database_secret()
    assert password in secret and b'LLM_API_KEY' not in secret


def test_explicit_secret_requires_same_origin_and_csrf(tmp_path):
    documents,config,generation,_=ready(tmp_path)
    app=create_app(tmp_path,adapter_factory=fake_adapter)
    with TestClient(app,base_url='http://127.0.0.1:17300') as client:
        csrf=client.get('/api/v1/session').json()['csrf_token']
        assert client.get('/api/v1/developer/database-secret').status_code in (404,405)
        assert client.post('/api/v1/developer/database-secret').status_code==403
        good={'Origin':'http://127.0.0.1:17300','X-CSRF-Token':csrf}
        response=client.post('/api/v1/developer/database-secret',headers=good)
        assert response.status_code==200 and response.headers['cache-control']=='no-store'
        assert 'graphen.env' in response.headers['content-disposition']
        assert response.content==DeveloperService(documents.store).export_database_secret()


def test_config_http_download_validates_snapshot_and_published_port(tmp_path,monkeypatch):
    documents,config,generation,_=ready(tmp_path)
    app=create_app(tmp_path,adapter_factory=fake_adapter)
    app.state.catalog.read=lambda *a,**kw:[{'snapshot_id':'known'}]
    monkeypatch.setenv('GRAPHEN_STUDIO_HOST_BOLT_PORT','18687')
    with TestClient(app,base_url='http://127.0.0.1:17300') as client:
        client.get('/api/v1/session')
        assert client.get('/api/v1/developer/config?snapshot_id=unknown').status_code==404
        response=client.get('/api/v1/developer/config?snapshot_id=known')
        assert response.status_code==200 and response.headers['cache-control']=='no-store'
        with zipfile.ZipFile(BytesIO(response.content)) as bundle:
            data=b'\n'.join(bundle.read(n) for n in bundle.namelist())
            assert b'127.0.0.1:18687' in bundle.read('graphen.yaml')
        assert documents.store.files.read('private/database-password') not in data
        assert config.load(generation.id).llm_api_key().encode() not in data

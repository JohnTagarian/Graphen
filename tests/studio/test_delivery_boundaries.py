import json
from pathlib import Path
import pytest
from graphen_studio.bootstrap import bootstrap
from graphen_studio.storage import StudioStore
from graphen_studio.models import StudioError


def test_completed_bootstrap_with_missing_metadata_fails_closed(tmp_path):
    bootstrap(tmp_path)
    with StudioStore(tmp_path).transaction() as db:db.execute('DELETE FROM installation')
    with pytest.raises(StudioError):bootstrap(tmp_path)


def test_missing_identity_over_populated_neo4j_data_fails_closed(tmp_path):
    from graphen_studio.bootstrap import guard_existing_database
    data=tmp_path/'neo4j';(data/'databases').mkdir(parents=True);(data/'databases'/'system').mkdir()
    with pytest.raises(StudioError):guard_existing_database(tmp_path/'studio',data)
    assert not (tmp_path/'studio'/'private'/'identity.json').exists()


def test_direct_host_entrypoint_defaults_to_loopback(tmp_path,monkeypatch):
    from graphen_studio.api import app
    monkeypatch.setenv('GRAPHEN_STUDIO_ROOT',str(tmp_path));monkeypatch.delenv('GRAPHEN_STUDIO_BIND_HOST',raising=False)
    observed={};monkeypatch.setattr('uvicorn.run',lambda application,**kwargs:observed.update(kwargs))
    app.main()
    assert observed['host']=='127.0.0.1'


def test_setup_and_prepare_accept_explicit_retry_links():
    from graphen_studio.api.schemas import CandidateRef,PrepareInput
    assert CandidateRef(candidate_id='candidate',retry_of='previous-job').retry_of=='previous-job'
    assert PrepareInput(retry_of='previous-job').retry_of=='previous-job'


def test_retry_routes_store_links_outside_operation_payload(tmp_path):
    from uuid import uuid4
    from fastapi.testclient import TestClient
    from graphen_studio.api.app import create_app
    from graphen_studio.configuration import ConfigurationService
    from test_configuration import settings
    app=create_app(tmp_path)
    client=TestClient(app,base_url='http://127.0.0.1:17300')
    store=app.state.store
    candidate=ConfigurationService(store).create_candidate(settings())
    csrf=client.get('/api/v1/session').json()['csrf_token']
    headers={'Origin':'http://127.0.0.1:17300','X-CSRF-Token':csrf}
    def submit(path,body):
        response=client.post(path,json=body,headers={**headers,'Idempotency-Key':str(uuid4())})
        assert response.status_code==202,response.text
        return response.json()['job_id']
    first=submit('/api/v1/provider-tests',{'candidate_id':candidate.id})
    store.jobs.claim_next();store.jobs.finish(first,None,'failed',{})
    second=submit('/api/v1/provider-tests',{'candidate_id':candidate.id,'retry_of':first})
    assert store.jobs.get(second).retry_of==first
    assert 'retry_of' not in store.jobs.get(second).payload
    store.jobs.claim_next();store.jobs.finish(second,None,'failed',{})
    upload=client.post('/api/v1/uploads',files={'file':('a.txt',b'policy')},headers=headers).json()['upload_id']
    first=submit(f'/api/v1/uploads/{upload}/prepare',{})
    store.jobs.claim_next();store.jobs.finish(first,None,'failed',{})
    second=submit(f'/api/v1/uploads/{upload}/prepare',{'retry_of':first})
    assert store.jobs.get(second).retry_of==first
    assert 'retry_of' not in store.jobs.get(second).payload


def test_generated_database_password_is_safe_for_neo4j_cli(tmp_path,monkeypatch):
    monkeypatch.setattr('graphen_studio.bootstrap.secrets.token_urlsafe',lambda size:'-random-leading-option')
    bootstrap(tmp_path)
    assert not (tmp_path/'private/database-password').read_text().startswith('-')

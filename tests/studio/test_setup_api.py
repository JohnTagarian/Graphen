from fastapi.testclient import TestClient
from graphen_studio.api.app import create_app
from test_configuration import settings
from test_worker import fake_adapter


def test_key_never_in_validation_response_and_status_responsive(tmp_path):
    with TestClient(create_app(tmp_path,adapter_factory=fake_adapter),base_url='http://127.0.0.1:17300') as client:
        csrf=client.get('/api/v1/session').json()['csrf_token']
        headers={'Origin':'http://127.0.0.1:17300','X-CSRF-Token':csrf}
        bad=settings();bad['llm']['unexpected']='private-api-key'
        response=client.post('/api/v1/settings/candidates',json=bad,headers=headers)
        assert response.status_code==422 and 'private-api-key' not in response.text
        response=client.post('/api/v1/settings/candidates',json=settings(),headers=headers)
        assert response.status_code==201 and 'secret-test-value' not in response.text
        assert response.json()['llm']['key_configured']
        assert client.get('/api/v1/status').status_code==200


def test_status_remains_responsive_while_provider_blocks(tmp_path):
    import threading,time
    from uuid import uuid4
    from test_worker import slow_adapter
    with TestClient(create_app(tmp_path,adapter_factory=slow_adapter),base_url='http://127.0.0.1:17300') as client:
        csrf=client.get('/api/v1/session').json()['csrf_token']
        headers={'Origin':'http://127.0.0.1:17300','X-CSRF-Token':csrf}
        candidate=client.post('/api/v1/settings/candidates',json=settings(),headers=headers).json()['candidate_id']
        ref=client.post('/api/v1/provider-tests',json={'candidate_id':candidate},headers={**headers,'Idempotency-Key':str(uuid4())}).json()
        end=time.monotonic()+10
        while time.monotonic()<end:
            if client.get('/api/v1/jobs/'+ref['job_id']).json()['state']=='running':break
            time.sleep(.05)
        else: raise AssertionError('worker never claimed')
        start=time.monotonic()
        assert client.get('/api/v1/status').status_code==200
        assert time.monotonic()-start<1

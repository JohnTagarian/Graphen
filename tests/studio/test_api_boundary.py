import pytest
from fastapi.testclient import TestClient
from graphen_studio.api.app import create_app


@pytest.fixture
def client(tmp_path):
    with TestClient(create_app(tmp_path),base_url='http://127.0.0.1:17300') as client:
        yield client


def test_session_and_host_origin_boundary(client):
    assert client.get('/api/v1/status').status_code==401
    assert client.get('/api/v1/session',headers={'Host':'evil.example'}).status_code==403
    assert client.get('/api/v1/session',headers={'Sec-Fetch-Site':'cross-site'}).status_code==403
    response=client.get('/api/v1/session')
    assert response.status_code==200 and response.headers['cache-control']=='no-store'
    policy=response.headers['content-security-policy']
    # Same-origin scripts only; blob: is allowed for Web Workers alone (graph layout runs in a worker built from bundled code).
    assert "script-src 'self';" in policy and "worker-src 'self' blob:;" in policy and "frame-ancestors 'none'" in policy
    assert 'HttpOnly' in response.headers['set-cookie'] and 'SameSite=strict' in response.headers['set-cookie']
    status=client.get('/api/v1/status')
    assert status.status_code==200 and status.json()['setup_state']=='new'
    assert isinstance(status.json()['worker_alive'],bool)
    assert client.get('/api/v1/no-such-route').status_code==404
    assert client.get('/api/v1/no-such-route').headers['content-type'].startswith('application/json')


def test_cross_origin_write_and_missing_csrf_rejected(client):
    csrf=client.get('/api/v1/session').json()['csrf_token']
    assert client.post('/api/v1/unknown',headers={'Origin':'https://evil.example','X-CSRF-Token':csrf}).status_code==403
    assert client.post('/api/v1/unknown',headers={'Origin':'http://127.0.0.1:17300'}).status_code==403
    assert client.post('/api/v1/unknown',headers={'Origin':'http://127.0.0.1:17300','X-CSRF-Token':csrf}).status_code==404


def test_reads_never_setup_sdk_and_validation_is_sanitized(client):
    client.get('/api/v1/session')
    response=client.get('/api/v1/jobs?limit=not-an-int&api_key=very-secret')
    assert response.status_code==422
    assert 'very-secret' not in response.text and 'not-an-int' not in response.text
    assert client.get('/api/v1/jobs').json()['items']==[]


def test_initial_browser_page_can_bootstrap_without_cookie(client):
    # Before static build the truthful response is UI_NOT_BUILT, not a session deadlock.
    assert client.get('/').status_code in (200,503)

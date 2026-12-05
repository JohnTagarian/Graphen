import time
from uuid import uuid4
from fastapi.testclient import TestClient
from graphen_studio.api.app import create_app
from test_worker import fake_adapter


def test_upload_prepare_preview_without_setup_or_llm_and_original(tmp_path):
    with TestClient(create_app(tmp_path,adapter_factory=fake_adapter),base_url='http://127.0.0.1:17300') as client:
        csrf=client.get('/api/v1/session').json()['csrf_token']
        headers={'Origin':'http://127.0.0.1:17300','X-CSRF-Token':csrf}
        r=client.post('/api/v1/uploads',files={'file':('policy.txt',b'Policy text','text/plain')},headers=headers)
        assert r.status_code==201
        upload=r.json()['upload_id']
        ref=client.post(f'/api/v1/uploads/{upload}/prepare',json={},headers={**headers,'Idempotency-Key':str(uuid4())}).json()
        end=time.monotonic()+10
        while time.monotonic()<end:
            job=client.get('/api/v1/jobs/'+ref['job_id']).json()
            if job['state'] not in ('queued','running'):break
            time.sleep(.05)
        assert job['state']=='completed'
        mid=job['result_ref']['id']
        assert client.get('/api/v1/preparations/'+mid).json()['chunk_count']==1
        assert client.get('/api/v1/preparations/'+mid+'/chunks').json()['items'][0]['text']=='Policy text'
        response=client.get('/api/v1/uploads/'+upload+'/original')
        assert response.content==b'Policy text' and 'attachment' in response.headers['content-disposition']
        assert client.get('/api/v1/status').json()['setup_state']=='new'
        assert client.get('/api/v1/uploads/not-an-id/original').status_code==404


def test_upload_wire_budget_and_unknown_multipart_fields(tmp_path):
    with TestClient(create_app(tmp_path,adapter_factory=fake_adapter),base_url='http://127.0.0.1:17300') as client:
        csrf=client.get('/api/v1/session').json()['csrf_token']
        headers={'Origin':'http://127.0.0.1:17300','X-CSRF-Token':csrf}
        response=client.post('/api/v1/uploads',content=b'',headers={**headers,'Content-Length':str(22*1024*1024),'Content-Type':'multipart/form-data; boundary=x'})
        assert response.status_code==413
        response=client.post('/api/v1/uploads',files={'file':('a.txt',b'policy')},data={'unexpected':'field'},headers=headers)
        assert response.status_code==422


def test_chunked_upload_without_content_length_is_bounded(tmp_path):
    with TestClient(create_app(tmp_path,adapter_factory=fake_adapter),base_url='http://127.0.0.1:17300') as client:
        csrf=client.get('/api/v1/session').json()['csrf_token']
        def body():
            yield b'--boundary\r\nContent-Disposition: form-data; name="file"; filename="large.txt"\r\n\r\n'
            for _ in range(337):yield b'x'*65536
            yield b'\r\n--boundary--\r\n'
        response=client.post('/api/v1/uploads',content=body(),headers={'Origin':'http://127.0.0.1:17300','X-CSRF-Token':csrf,'Content-Type':'multipart/form-data; boundary=boundary'})
        assert response.status_code==413
        assert not list(tmp_path.rglob('.tmp-*'))

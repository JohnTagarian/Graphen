from io import BytesIO
from types import SimpleNamespace
from uuid import uuid4
import pytest
from fastapi.testclient import TestClient
from graphen_sdk import (DeactivationReceipt, DeletionReceipt, DocumentSummary, LeaseLost, SnapshotNotFound,
                         VersionConflict, VersionIsCurrent, VersionNotFound, WorkspaceBusy)
from graphen_studio.api.app import create_app
from graphen_studio.catalog import CatalogReader
from graphen_studio.documents import DocumentService
from graphen_studio.jobs import JobService
from graphen_studio.models import Job, StudioError
from graphen_studio.queries import QueryService
from graphen_studio.sdk_adapter import SDKAdapter
from graphen_studio.worker import Worker
from test_import_jobs import ready
from test_query_runs import QueryAdapter, query_job

ORIGIN = 'http://127.0.0.1:17300'


def client_for(tmp_path):
    service, config, generation, request = ready(tmp_path)
    app = create_app(tmp_path)  # no context manager: no worker process races these tests
    client = TestClient(app, base_url=ORIGIN)
    headers = {'Origin': ORIGIN, 'X-CSRF-Token': client.get('/api/v1/session').json()['csrf_token']}
    return app, service, generation, request, client, headers


def job_headers(headers):
    return {**headers, 'Idempotency-Key': str(uuid4())}


def payload(store, job_id):
    with store.connect() as db:
        import json
        return json.loads(db.execute('SELECT payload_json FROM jobs WHERE id=?', (job_id,)).fetchone()[0])


class CorpusAdapter:
    def __init__(self, error=None):
        self.error, self.calls = error, []

    def close(self): pass

    def _result(self, name, value, kwargs):
        self.calls.append((name, kwargs))
        if self.error: raise self.error
        return value

    def update_document(self, **kwargs):
        return self._result('update', DocumentSummary(document_id=kwargs['document_id'], title=kwargs.get('title')), kwargs)

    def deactivate(self, **kwargs):
        return self._result('deactivate', DeactivationReceipt(document_id=kwargs['document_id'], previous_version=kwargs['expected_current'],
                                                              before_snapshot_id='before', after_snapshot_id='after'), kwargs)

    def delete(self, **kwargs):
        version = kwargs['version']
        return self._result('delete', DeletionReceipt(document_id=kwargs['document_id'], versions=[version] if version else ['v1', 'v2'],
                                                      document_deleted=version is None, removed_snapshot_ids=['old-a', 'old-b'],
                                                      removed_chunks=2, removed_assertions=3, removed_entities=1), kwargs)


def run(store, adapter):
    job = store.jobs.claim_next()
    Worker(store, lambda config: adapter).execute(job)
    return store.jobs.get(job.id)


def test_catalog_reads_pass_query_overview_and_subgraph(tmp_path, monkeypatch):
    app, _, _, _, client, _ = client_for(tmp_path)
    monkeypatch.setattr(app.state.catalog, 'read', lambda operation, **kw: dict(op=operation, **kw))
    root = '/api/v1'
    assert client.get(root + '/documents?q=Pump%20manual').json()['items'] == dict(op='list_documents', limit=50, offset=0, q='Pump manual')
    assert client.get(root + '/documents?q=' + 'x' * 201).status_code == 422
    assert client.get(root + '/graph/overview').json() == dict(op='graph_overview', snapshot_id=None, limit=10)
    assert client.get(root + '/graph/overview?snapshot_id=old&limit=3').json() == dict(op='graph_overview', snapshot_id='old', limit=3)
    for query in ('limit=0', 'limit=101'):
        assert client.get(root + '/graph/overview?' + query).status_code == 422
    assert client.get(root + '/graph/subgraph').json() == dict(op='graph_subgraph', snapshot_id=None, name='', kind='',
                                                              entity_type='', relation='', limit=80)
    result = client.get(root + '/graph/subgraph?name=P7&kind=Pump&relation=USES&entity_type=Material&limit=150').json()
    assert (result['name'], result['kind'], result['relation'], result['entity_type'], result['limit']) == ('P7', 'Pump', 'USES', 'Material', 150)
    for query in ('limit=0', 'limit=151', 'limit=x'):
        assert client.get(root + '/graph/subgraph?' + query).status_code == 422


def test_catalog_errors_map_for_graph_reads(tmp_path):
    service, _, _, _ = ready(tmp_path)
    for error, status in ((SnapshotNotFound('gone'), 404), (ValueError('bad focus'), 422), (RuntimeError('db'), 503)):
        class Adapter:
            def __init__(self, config): pass
            def catalog(self, *args, **kwargs): raise error
            def close(self): pass
        with pytest.raises(StudioError) as caught:
            CatalogReader(service.store, Adapter).read('graph_subgraph', name='P7', kind='Pump')
        assert caught.value.status == status


def test_snapshot_labels_join_upsert_and_clear(tmp_path, monkeypatch):
    app, service, _, _, client, headers = client_for(tmp_path)
    snapshots = [dict(snapshot_id='snap-a', versions={}, manifest_ids={}), dict(snapshot_id='snap-b', versions={}, manifest_ids={})]
    monkeypatch.setattr(app.state.catalog, 'read', lambda operation, **kw: snapshots if kw['offset'] == 0 else [])
    url = '/api/v1/snapshots/snap-a/label'
    assert client.put(url, json={'label': 'before'}).status_code == 403
    response = client.put(url, json={'label': '  Before release '}, headers=headers)
    assert response.status_code == 200 and response.json() == dict(snapshot_id='snap-a', label='Before release')
    assert client.put(url, json={'label': 'Renamed'}, headers=headers).json()['label'] == 'Renamed'
    assert [s['label'] for s in client.get('/api/v1/snapshots').json()['items']] == ['Renamed', None]
    assert client.put('/api/v1/snapshots/missing/label', json={'label': 'x'}, headers=headers).status_code == 404
    for body in ({'label': 'x' * 201}, {}, {'label': None}):
        assert client.put(url, json=body, headers=headers).status_code == 422
    assert client.put('/api/v1/snapshots/%20/label', json={'label': 'x'}, headers=headers).status_code == 422
    assert client.put(url, json={'label': ''}, headers=headers).json() == dict(snapshot_id='snap-a', label=None)
    assert client.get('/api/v1/snapshots').json()['items'][0]['label'] is None
    # Clearing never needs the corpus; an unknown snapshot simply has no label.
    assert client.put('/api/v1/snapshots/missing/label', json={'label': ''}, headers=headers).status_code == 200


def test_metadata_job_route_validation_and_payload(tmp_path):
    app, service, generation, _, client, headers = client_for(tmp_path)
    url = '/api/v1/documents/pump%20%2F%20Caf%C3%A9/metadata'
    response = client.put(url, json={'title': ' Pump manual ', 'tags': ['ops', 'ops ']}, headers=job_headers(headers))
    assert response.status_code == 202 and set(response.json()) == {'job_id', 'state', 'poll_url'}
    assert payload(service.store, response.json()['job_id']) == {'document_id': 'pump / Café', 'title': 'Pump manual', 'tags': ['ops', 'ops']}
    cleared = client.put(url, json={'description': None}, headers=job_headers(headers)).json()
    assert payload(service.store, cleared['job_id']) == {'document_id': 'pump / Café', 'description': None}
    for body in ({}, {'title': 'x' * 201}, {'description': 'x' * 2001}, {'tags': ['x' * 41]},
                 {'tags': [str(i) for i in range(21)]}, {'tags': 'ops'}, {'title': 'x', 'unknown': 1}):
        assert client.put(url, json=body, headers=job_headers(headers)).status_code == 422, body
    assert client.put(url, json={'tags': ['ops'] * 25}, headers=job_headers(headers)).status_code == 202
    assert client.put('/api/v1/documents/%20/metadata', json={'title': 'x'}, headers=job_headers(headers)).status_code == 422
    assert client.put(url, json={'title': 'x'}, headers=headers).json()['error']['code'] == 'IDEMPOTENCY_REQUIRED'
    key = job_headers(headers)
    assert client.put(url, json={'title': 'x'}, headers=key).status_code == 202
    assert client.put(url, json={'title': 'y'}, headers=key).json()['error']['code'] == 'IDEMPOTENCY_CONFLICT'


def test_deactivation_and_deletion_routes(tmp_path):
    app, service, generation, _, client, headers = client_for(tmp_path)
    store = service.store
    ref = client.post('/api/v1/deactivations', json={'document_id': 'pump', 'expected_current': 'v1'}, headers=job_headers(headers))
    assert ref.status_code == 202 and payload(store, ref.json()['job_id']) == {'document_id': 'pump', 'expected_current': 'v1'}
    for body in ({'document_id': 'pump'}, {'document_id': 'pump', 'expected_current': None}, {'document_id': ' ', 'expected_current': 'v1'}):
        assert client.post('/api/v1/deactivations', json=body, headers=job_headers(headers)).status_code == 422
    version = client.post('/api/v1/deletions', json={'document_id': 'pump', 'version': 'v1'}, headers=job_headers(headers))
    assert payload(store, version.json()['job_id']) == {'document_id': 'pump', 'version': 'v1', 'expected_current': None}
    document = client.post('/api/v1/deletions', json={'document_id': 'pump', 'version': None, 'expected_current': None}, headers=job_headers(headers))
    assert document.status_code == 202 and payload(store, document.json()['job_id'])['version'] is None
    for body in ({'document_id': 'pump', 'version': None}, {'document_id': 'pump'}, {'document_id': 'pump', 'version': ' '}):
        assert client.post('/api/v1/deletions', json=body, headers=job_headers(headers)).status_code == 422
    assert {job.kind for job in store.jobs.list()} >= {'deactivate', 'delete'}


def test_corpus_edit_routes_require_configured_workspace(tmp_path):
    app = create_app(tmp_path)
    client = TestClient(app, base_url=ORIGIN)
    headers = job_headers({'Origin': ORIGIN, 'X-CSRF-Token': client.get('/api/v1/session').json()['csrf_token']})
    for method, path, body in (('put', '/documents/pump/metadata', {'title': 'x'}),
                               ('post', '/deactivations', {'document_id': 'pump', 'expected_current': 'v1'}),
                               ('post', '/deletions', {'document_id': 'pump', 'version': 'v1'})):
        response = getattr(client, method)('/api/v1' + path, json=body, headers=headers)
        assert response.status_code == 409 and response.json()['error']['code'] == 'WORKSPACE_NOT_CONFIGURED'


def test_worker_saves_receipts_and_deletion_cleans_bindings_and_labels(tmp_path):
    app, service, generation, request, client, headers = client_for(tmp_path)
    store = service.store
    for document, version in (('pump', 'v1'), ('pump', 'v2'), ('other', 'v1')):
        service.submit_import({**request, 'document_id': document, 'version': version}, str(uuid4()))
    store.jobs.interrupt_pending()
    with store.transaction() as db:
        db.executemany('INSERT INTO snapshot_labels(snapshot_id,label,observed_at) VALUES(?,?,?)',
                       [('old-a', 'A', 'now'), ('kept', 'K', 'now')])
    adapter = CorpusAdapter()
    jobs = JobService(store)
    jobs.enqueue('document_update', {'document_id': 'pump', 'title': 'Pump'}, generation.id, str(uuid4()))
    done = run(store, adapter)
    assert done.state == 'completed' and done.result_ref.kind == 'document'
    assert client.get(f'/api/v1/jobs/{done.id}/result').json()['title'] == 'Pump'
    jobs.enqueue('deactivate', {'document_id': 'pump', 'expected_current': 'v2'}, generation.id, str(uuid4()))
    done = run(store, adapter)
    assert done.result_ref.kind == 'deactivation' and client.get(f'/api/v1/jobs/{done.id}/result').json()['previous_version'] == 'v2'
    jobs.enqueue('delete', {'document_id': 'pump', 'version': 'v1', 'expected_current': None}, generation.id, str(uuid4()))
    done = run(store, adapter)
    assert done.state == 'completed' and done.result_ref.kind == 'deletion'
    assert client.get(f'/api/v1/jobs/{done.id}/result').json()['removed_snapshot_ids'] == ['old-a', 'old-b']
    with pytest.raises(StudioError):
        store.import_binding('pump', 'v1')
    assert store.import_binding('pump', 'v2') and store.import_binding('other', 'v1')
    with store.connect() as db:
        assert [r[0] for r in db.execute('SELECT snapshot_id FROM snapshot_labels')] == ['kept']
    jobs.enqueue('delete', {'document_id': 'pump', 'version': None, 'expected_current': None}, generation.id, str(uuid4()))
    assert run(store, adapter).state == 'completed'
    with pytest.raises(StudioError):
        store.import_binding('pump', 'v2')
    assert store.import_binding('other', 'v1')
    assert adapter.calls[0] == ('update', {'document_id': 'pump', 'title': 'Pump'})


@pytest.mark.parametrize('kind,error,code', [
    ('delete', VersionIsCurrent('current'), 'VERSION_IS_CURRENT'),
    ('delete', VersionConflict('changed'), 'VERSION_CONFLICT'),
    ('delete', LeaseLost('lost'), 'WORKSPACE_BUSY'),
    ('deactivate', WorkspaceBusy('busy'), 'WORKSPACE_BUSY'),
    ('deactivate', VersionNotFound('missing'), 'NOT_FOUND'),
    ('document_update', ValueError('title too long'), 'VALIDATION_ERROR'),
    ('document_update', RuntimeError('private detail'), 'OPERATION_FAILED'),
])
def test_corpus_edit_errors_map_without_studio_cleanup(tmp_path, kind, error, code):
    service, _, generation, request = ready(tmp_path)
    store = service.store
    service.submit_import(request, str(uuid4()))
    store.jobs.interrupt_pending()
    body = {'document_id': 'pump', 'version': 'v1', 'expected_current': None} if kind == 'delete' else \
        {'document_id': 'pump', 'expected_current': 'v1'} if kind == 'deactivate' else {'document_id': 'pump', 'title': 'x'}
    JobService(store).enqueue(kind, body, generation.id, str(uuid4()))
    failed = run(store, CorpusAdapter(error))
    assert failed.state == 'failed' and failed.error['code'] == code and failed.result_ref is None
    assert 'private detail' not in failed.model_dump_json()
    assert store.import_binding('pump', 'v1')


def test_activation_keeps_existing_missing_version_code(tmp_path):
    service, _, generation, _ = ready(tmp_path)
    class Adapter(CorpusAdapter):
        def activate(self, **kwargs): raise VersionNotFound('missing')
    JobService(service.store).enqueue('activate', {'document_id': 'pump', 'version': 'v9', 'expected_current': None}, generation.id, str(uuid4()))
    assert run(service.store, Adapter()).error['code'] == 'VERSION_UNAVAILABLE'


class ReconcileEngine:
    def __init__(self, documents=(), versions=()):
        self.documents, self.versions = list(documents), set(versions)

    def list_documents(self, *, limit=50, offset=0):
        return self.documents[offset:offset + limit]

    def get_document_version(self, document_id, version):
        if (document_id, version) not in self.versions: raise VersionNotFound('missing')

    def list_document_versions(self, document_id, *, limit=50, offset=0):
        if not any(d == document_id for d, _ in self.versions): raise VersionNotFound('missing')
        return []


def observe(engine, kind, body):
    adapter = object.__new__(SDKAdapter)
    adapter.engine = engine
    job = Job(id='job-1', kind=kind, state='interrupted', stage='running', config_generation=None,
              created_at='2026-12-12T00:00:00Z', payload=body)
    return adapter.reconcile(job)


def test_reconcile_inspects_domain_without_replay():
    pump = DocumentSummary(document_id='pump', current_version='v2', title='Pump', tags=['ops'])
    engine = ReconcileEngine([pump], {('pump', 'v2')})
    deleted = observe(engine, 'delete', {'document_id': 'pump', 'version': 'v1', 'expected_current': None})
    assert deleted.domain_state == 'deleted' and not deleted.can_confirm_domain_success
    present = observe(engine, 'delete', {'document_id': 'pump', 'version': None, 'expected_current': 'v2'})
    assert present.domain_state == 'present' and present.retry_action == 'submit_new_job' and 'Current version is v2' in present.message
    assert observe(ReconcileEngine(), 'delete', {'document_id': 'pump', 'version': None, 'expected_current': None}).domain_state == 'deleted'
    current = observe(engine, 'deactivate', {'document_id': 'pump', 'expected_current': 'v2'})
    assert current.domain_state == 'current_observed' and 'Current version is v2' in current.message
    matches = observe(engine, 'document_update', {'document_id': 'pump', 'title': ' Pump ', 'tags': ['ops', 'ops']})
    assert matches.domain_state == 'metadata_matches' and matches.retry_action is None
    assert observe(engine, 'document_update', {'document_id': 'pump', 'description': 'new'}).domain_state == 'metadata_differs'
    assert observe(ReconcileEngine(), 'document_update', {'document_id': 'pump', 'title': 'x'}).domain_state == 'missing'


def test_worker_routes_new_kinds_to_domain_inspection(tmp_path):
    service, _, generation, _ = ready(tmp_path)
    seen = []
    class Adapter(CorpusAdapter):
        def reconcile(self, job): seen.append(job.kind); return SimpleNamespace(kind=job.kind)
    worker = Worker(service.store, lambda config: Adapter())
    for kind in ('document_update', 'deactivate', 'delete'):
        job = Job(id=kind, kind=kind, state='interrupted', stage='x', config_generation=generation.id, created_at='now', payload={})
        assert worker.reconcile(job).kind == kind
    assert seen == ['document_update', 'deactivate', 'delete']


def test_delete_preparation_guards_and_removes_unused_files(tmp_path):
    app, service, generation, request, client, headers = client_for(tmp_path)
    store = service.store
    manifest = service.get_manifest(request['manifest_id'])
    assert client.delete('/api/v1/preparations/unknown', headers=headers).status_code == 404
    service.submit_import(request, str(uuid4()))
    response = client.delete('/api/v1/preparations/' + manifest.manifest_id, headers=headers)
    assert response.status_code == 409 and response.json()['error']['code'] == 'PREPARATION_IN_USE'
    # A queued preparation of the same upload also blocks deletion.
    upload = service.upload(BytesIO(b'Gasket policy.'), 'gasket.txt')
    first = service.prepare(upload.id)
    second = service.prepare(upload.id, chunk_size=300, overlap=10)
    JobService(store).enqueue('prepare', {'upload_id': upload.id, 'chunk_size': 400, 'overlap': 0}, None, str(uuid4()))
    assert client.delete('/api/v1/preparations/' + first.manifest_id, headers=headers).status_code == 409
    store.jobs.interrupt_pending()
    assert client.delete('/api/v1/preparations/' + first.manifest_id, headers=headers).status_code == 204
    assert not (store.root / 'prepared' / first.manifest_id).exists()
    assert (store.root / upload.relative_path).exists() and service.get_upload(upload.id)
    assert client.delete('/api/v1/preparations/' + second.manifest_id, headers=headers).status_code == 204
    assert not (store.root / 'uploads' / upload.id).exists()
    with pytest.raises(StudioError):
        service.get_upload(upload.id)
    names = [p['manifest_id'] for p in client.get('/api/v1/preparations').json()['items']]
    assert names == [manifest.manifest_id]
    assert client.delete('/api/v1/preparations/' + first.manifest_id, headers=headers).status_code == 404


def test_delete_query_run_keeps_job_record(tmp_path):
    app, service, generation, _, client, headers = client_for(tmp_path)
    store = service.store
    job = query_job(store, generation)
    run = QueryService(store, QueryAdapter()).execute(job)
    assert client.delete('/api/v1/queries/' + run.id).status_code == 403
    assert client.delete('/api/v1/queries/' + run.id, headers=headers).status_code == 204
    assert not (store.root / 'results' / f'{job.id}.json').exists()
    assert client.get('/api/v1/queries/' + run.id).status_code == 404
    assert client.get('/api/v1/queries').json()['items'] == []
    assert client.get('/api/v1/jobs/' + job.id).json()['state'] == 'completed'
    assert client.delete('/api/v1/queries/' + run.id, headers=headers).status_code == 404


def test_file_removal_never_follows_symlinks(tmp_path):
    from graphen_studio.storage import FileStore
    outside = tmp_path / 'outside'
    outside.mkdir()
    (outside / 'keep.txt').write_text('keep')
    root = tmp_path / 'root'
    root.mkdir()
    files = FileStore(root)
    files.write('prepared/m/chunks.json', b'[]')
    (root / 'prepared' / 'm' / 'link').symlink_to(outside)
    files.remove('prepared/m')
    files.remove('prepared/missing')
    files.remove('missing/also')
    assert not (root / 'prepared' / 'm').exists() and (outside / 'keep.txt').read_text() == 'keep'

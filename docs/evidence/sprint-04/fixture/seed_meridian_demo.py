"""Load the Meridian Quay sample corpus into the demo Studio through its public HTTP API."""
import os
import sys
import time
import uuid
from pathlib import Path
import httpx

BASE = os.environ.get('DEMO_BASE', 'http://127.0.0.1:18410')
CORPUS = Path(os.environ.get('DEMO_CORPUS', '/app/examples/meridian-corpus/documents'))
client = httpx.Client(base_url=BASE + '/api/v1', headers={'Origin': BASE, 'Sec-Fetch-Site': 'same-origin'}, timeout=60)
csrf = client.get('/session').json()['csrf_token']


def call(method, path, **kwargs):
    headers = {'X-CSRF-Token': csrf, 'Idempotency-Key': str(uuid.uuid4())}
    response = client.request(method, path, headers=headers, **kwargs)
    if response.status_code >= 400:
        sys.exit(f'{method} {path} -> {response.status_code} {response.text}')
    return response.json() if response.content else None


def wait(job):
    while True:
        state = client.get(f'/jobs/{job["job_id"]}').json()
        if state['state'] in ('completed', 'failed', 'interrupted', 'cancelled'):
            if state['state'] != 'completed':
                sys.exit(f'job {job["job_id"]} {state["state"]}: {state.get("error")}')
            return state
        time.sleep(0.4)


generation = client.get('/status').json()['active_generation']
current = {}
files = sorted(CORPUS.glob('*__v1.txt')) + sorted(CORPUS.glob('*__v2.txt'))
for path in files:
    document_id, version = path.stem.split('__')
    upload = call('POST', '/uploads', files={'file': (path.name, path.read_bytes(), 'text/plain')})
    manifest = wait(call('POST', f'/uploads/{upload["upload_id"]}/prepare', json={'chunk_size': 900, 'overlap': 100}))['result_ref']['id']
    warnings = [w['id'] for w in client.get(f'/preparations/{manifest}').json().get('warnings', [])]
    wait(call('POST', '/imports', json={'manifest_id': manifest, 'document_id': document_id, 'version': version,
                                        'config_generation': generation, 'acknowledged_warning_ids': warnings}))
    wait(call('POST', '/activations', json={'document_id': document_id, 'version': version, 'expected_current': current.get(document_id)}))
    current[document_id] = version
    print('loaded', document_id, version, flush=True)

for question, tool in [('Who owns the temperature excursion SOP MQL-SOP-005?', 'graph'),
                       ('Which vehicle was involved in incident MQL-INC-047?', 'graph'),
                       ('What service credit applies to a confirmed excursion for Siam Fresh Dairy?', 'vector')]:
    wait(call('POST', '/queries', json={'question': question, 'tool': tool, 'output': 'answer', 'top_k': 5}))
    print('query', question, flush=True)
print('seeded', len(files), 'files')

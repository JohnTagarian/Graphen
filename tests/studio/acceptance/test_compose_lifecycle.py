import http.cookiejar
import json
import os
from pathlib import Path
import socket
import subprocess
from urllib.request import Request, build_opener, HTTPCookieProcessor


def browser(lab, phase):
    repo = lab['repo']
    stage=os.environ.get('GRAPHEN_STUDIO_ACCEPTANCE_EVIDENCE','11-acceptance')
    assert stage in ('11-acceptance','12-final-review')
    evidence = '/app/docs/evidence/sprint-02/'+stage+'/browser/' + phase
    command = ['docker', 'run', '--rm', '--network', 'host',
               '-v', str(repo) + ':/app', '-w', '/app/studio/frontend',
               '-e', 'PLAYWRIGHT_BROWSERS_PATH=/app/.scratch/ms-playwright',
               '-e', 'STUDIO_TEST_CDP=' + os.environ.get('STUDIO_TEST_CDP','http://127.0.0.1:19222'),
               '-e', 'STUDIO_TEST_ORIGIN=http://127.0.0.1:' + str(lab['port']),
               '-e', 'STUDIO_TEST_STATE=/app/.scratch/acceptance/' + lab['name'] + '/browser-state.json',
               '-e', 'STUDIO_TEST_OUTPUT=' + evidence, '-e', 'STUDIO_TEST_PHASE=' + phase,
               'node:24-alpine', 'npm', 'run', 'test:e2e']
    result = subprocess.run(command, text=True, capture_output=True)
    (repo/'docs/evidence/sprint-02'/stage/f'{phase}-runner.log').write_text(result.stdout+result.stderr)
    assert result.returncode == 0, result.stdout + result.stderr
    print(result.stdout)


def test_installed_compose_browser_lifecycle_and_restart(compose_lab):
    lab = compose_lab
    run = lab['run']
    # Stock delivered entrypoint imports installed packages and serves bundled UI.
    proof = run('exec', '-T', 'studio', 'python', '-c',
                'import graphen_sdk,graphen_studio; print(graphen_sdk.__file__); print(graphen_studio.__file__)').stdout
    assert 'site-packages' in proof and '/app/src/' not in proof
    print('Installed package paths:', proof)
    # The acceptance server changes only the model dependency via Python DI.
    override = json.loads(lab['override'].read_text())
    override['services']['studio'] = {
        'command': ['python', '/fixtures/studio/live_server.py'],
        'environment': {'PYTHONPATH': '/fixtures:/fixtures/studio:/fixtures/integration'},
        'volumes': [str(lab['repo'] / 'tests') + ':/fixtures:ro'],
    }
    lab['override'].write_text(json.dumps(override))
    run('up', '-d', '--no-build', '--force-recreate', 'studio')
    lab['ready']()
    browser(lab, 'setup-recovery')
    browser(lab, 'lifecycle')
    run('exec','-T','studio','python','-c',"from pathlib import Path;Path('/data/acceptance-revoke-old-key').write_text('test-only revoked key')")
    browser(lab, 'recovery')
    state = json.loads((lab['root'] / 'browser-state.json').read_text())
    run('restart', 'studio', 'neo4j')
    lab['ready']()
    browser(lab, 'restore')
    # Export a consumer workspace without retaining credentials in evidence/trace.
    origin = f"http://127.0.0.1:{lab['port']}"
    client = build_opener(HTTPCookieProcessor(http.cookiejar.CookieJar()))
    csrf = json.load(client.open(origin + '/api/v1/session'))['csrf_token']
    output = lab['root'] / 'consumer'
    output.mkdir()
    import zipfile
    from io import BytesIO
    bundle = client.open(origin + '/api/v1/developer/config?snapshot_id=' + state['before']).read()
    with zipfile.ZipFile(BytesIO(bundle)) as archive:
        archive.extractall(output)
    secret = client.open(Request(origin + '/api/v1/developer/database-secret', data=b'', method='POST',
                                 headers={'Origin': origin, 'X-CSRF-Token': csrf})).read()
    (output / 'graphen.env').write_bytes(secret)
    (output / 'graphen.env').chmod(0o600)
    script = """import json,sys
from types import SimpleNamespace
from unittest.mock import patch
import graphen_sdk
sys.path.insert(0,sys.argv[1])
from query_example import query
with patch('graphen_sdk.engine.Engine._get_query_encoder',lambda self:SimpleNamespace(encode=lambda text:[0.,1.])):
    result=query('How many days of annual leave?')
assert 'site-packages' in graphen_sdk.__file__
assert result.chunks and '10 days' in result.chunks[0].text
print('PASS installed host-style SDK reads exported historical 10-day snapshot while Studio current is 15 days')
"""
    (output / 'verify.py').write_text(script)
    # Existing test runtime contains SDK dependencies; install a fresh wheel in a container-only consumer env.
    command = ['docker', 'run', '--rm', '--network', 'host', '-v', str(lab['repo']) + ':/app',
               'graphen-studio-dev:sprint02', 'sh', '-c',
               'python -m pip wheel --no-deps --no-build-isolation /app -w /tmp/wheels >/dev/null && '
               'python -m venv --system-site-packages /tmp/consumer && '
               '/tmp/consumer/bin/pip install --no-deps --ignore-installed /tmp/wheels/*.whl >/dev/null && '
               'cd /tmp && unset PYTHONPATH && /tmp/consumer/bin/python "$1/verify.py" "$1"',
               'sh', '/app/.scratch/acceptance/' + lab['name'] + '/consumer']
    result = subprocess.run(command, capture_output=True, text=True)
    assert result.returncode == 0, result.stdout + result.stderr
    print(result.stdout)
    # Port collision must fail without rotating credentials or deleting data.
    run('stop', 'studio')
    collision = socket.socket()
    collision.bind(('127.0.0.1', 0))
    collision.listen()
    original_port=lab['env']['GRAPHEN_STUDIO_PORT']
    lab['env']['GRAPHEN_STUDIO_PORT']=str(collision.getsockname()[1])
    try:
        assert run('up', '-d', '--no-build', 'studio', check=False).returncode != 0
    finally:
        lab['env']['GRAPHEN_STUDIO_PORT']=original_port
        collision.close()
    run('up', '-d', '--no-build', 'studio')
    lab['ready']()
    browser(lab, 'restore-collision')
    print('PASS retained volumes after restart and port collision; no auth rotation')

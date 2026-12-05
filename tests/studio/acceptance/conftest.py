"""Own a uniquely named Compose project. Opt in explicitly; never reuse user data."""
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import time
from uuid import uuid4
from urllib.request import urlopen
import pytest


def free_port():
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        return sock.getsockname()[1]


@pytest.fixture(scope='module')
def compose_lab():
    if os.environ.get('GRAPHEN_STUDIO_RUN_COMPOSE_TESTS') != '1':
        pytest.skip('requires GRAPHEN_STUDIO_RUN_COMPOSE_TESTS=1 (owned installed-image Compose acceptance)')
    repo = Path(os.environ.get('GRAPHEN_COMPOSE_REPO', Path(__file__).resolve().parents[3]))
    name = 'graphen-accept-' + uuid4().hex[:10]
    root = repo / '.scratch' / 'acceptance' / name
    root.mkdir(parents=True)
    marker = root / '.owned'
    marker.write_text(name)
    port, bolt = free_port(), free_port()
    while port == bolt:
        bolt = free_port()
    env = {**os.environ, 'GRAPHEN_STUDIO_PORT': str(port), 'GRAPHEN_STUDIO_BOLT_PORT': str(bolt)}
    volumes = {}
    for volume in ('studio-data', 'model-cache', 'neo4j-data', 'neo4j-logs', 'neo4j-plugins'):
        directory = root / volume
        directory.mkdir(mode=0o777)
        directory.chmod(0o777)
        volumes[volume] = {'driver': 'local', 'driver_opts': {'type': 'none', 'o': 'bind', 'device': str(directory)}}
    # Optional jars may be copied only from an explicitly marked test workspace.
    services = {}
    cached = os.environ.get('GRAPHEN_STUDIO_PLUGIN_CACHE_WORKSPACE')
    if cached:
        import yaml
        cache = Path(cached)
        config = yaml.safe_load((cache / 'graphen.yaml').read_text())
        assert (cache / '.graphen-test-owned').read_text() == config['workspace_id']
        for jar in (cache / 'plugins').glob('*.jar'):
            shutil.copyfile(jar, root / 'neo4j-plugins' / jar.name)
        assert len(list((root / 'neo4j-plugins').glob('*.jar'))) >= 2
        services['neo4j'] = {'environment': {'NEO4J_PLUGINS': '[]'}}
    override = root / 'override.json'
    override.write_text(json.dumps({'volumes': volumes, 'services': services}))
    command = ['docker', 'compose', '--project-directory', str(repo), '-p', name, '-f', str(repo / 'studio.compose.yaml'), '-f', str(override)]
    def run(*args, check=True):
        result = subprocess.run(command + list(args), env=env, text=True, capture_output=True)
        if check and result.returncode:
            raise AssertionError(result.stdout + result.stderr)
        return result
    def ready():
        deadline = time.monotonic() + 180
        while time.monotonic() < deadline:
            try:
                with urlopen(f'http://127.0.0.1:{port}/', timeout=2) as response:
                    health=subprocess.run(['docker','inspect',name+'-neo4j-1','--format','{{.State.Health.Status}}'],capture_output=True,text=True)
                    if response.status == 200 and health.stdout.strip()=='healthy':
                        return
            except Exception:
                pass
            time.sleep(.5)
        raise AssertionError('Studio did not become ready: ' + run('logs', '--tail', '30', check=False).stdout)
    lab = dict(repo=repo, name=name, root=root, port=port, bolt=bolt, env=env, run=run, ready=ready, override=override)
    try:
        run('up', '-d', '--no-build')
        ready()
        yield lab
    finally:
        assert marker.read_text() == name and root.parent == repo / '.scratch/acceptance'
        run('down', '-v', '--remove-orphans')
        # Keep bind-mounted data for inspection, credentials remain outside durable evidence.

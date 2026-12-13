"""Serve a disposable Studio for Sprint 4 evidence on a marked, test-owned Neo4j workspace.

Usage (inside the dev image, --network host):
  DEMO_WORKSPACE=/app/.scratch/neo4j-demo-s4 GRAPHEN_STUDIO_ROOT=/app/.scratch/studio-demo-s4 \
  DEMO_PORT=18410 PYTHONPATH=/app/src:/app/tests:/app/docs/evidence/sprint-04/fixture python serve_meridian_demo.py
"""
import json
import os
from pathlib import Path
from graphen_sdk import Engine
from graphen_sdk.config import SDKConfig
from graphen_studio.bootstrap import bootstrap
from graphen_studio.storage import StudioStore
from graphen_studio.configuration import ConfigurationService


def initialize():
    template = Path(os.environ['DEMO_WORKSPACE'])
    config = SDKConfig.from_file(template / 'graphen.yaml')
    assert (template / '.graphen-test-owned').read_text() == config.workspace_id, 'refusing: workspace is not test-owned'
    root = Path(os.environ['GRAPHEN_STUDIO_ROOT'])
    os.environ['GRAPHEN_STUDIO_DATABASE_URI'] = config.database.uri
    if not (root / 'private/bootstrap-complete').exists():
        with Engine(config) as engine:
            engine.setup()
        store = StudioStore(root)
        store.files.write('private/identity.json', json.dumps({'workspace_id': config.workspace_id}).encode())
        store.files.write('private/database-password', config.database_password().encode())
        bootstrap(root)
        service = ConfigurationService(store)
        generation = service.create_candidate(dict(name='Meridian demo (deterministic, no model calls)', embedding=config.embedding.model_dump(),
                                                   llm=dict(provider='openrouter', model='test/model', api_key='fixture-not-real-key')))
        service.pin_embedding(generation.id, config.embedding.fingerprint)
        service.promote(generation.id)
    return root


if __name__ == '__main__':
    import uvicorn
    from graphen_studio.api.app import create_app
    from meridian_demo import MeridianDemoAdapter
    port = int(os.environ.get('DEMO_PORT', '18410'))
    os.environ['GRAPHEN_STUDIO_ORIGIN'] = f'http://127.0.0.1:{port}'
    app = create_app(initialize(), adapter_factory=MeridianDemoAdapter)
    uvicorn.run(app, host='127.0.0.1', port=port, access_log=False)

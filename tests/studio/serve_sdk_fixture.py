"""Browser-only deterministic models on the marked, test-owned Neo4j service."""
import json
import os
from pathlib import Path
from graphen_sdk import Engine
from graphen_sdk.config import SDKConfig
from graphen_studio.bootstrap import bootstrap
from graphen_studio.storage import StudioStore
from graphen_studio.configuration import ConfigurationService
from graphen_studio.api.app import create_app
from integration.test_studio_version_lifecycle import ModelDoubleAdapter


def initialize():
    template=Path('/app/.scratch/neo4j-test')
    config=SDKConfig.from_file(template/'graphen.yaml')
    assert (template/'.graphen-test-owned').read_text()==config.workspace_id
    assert config.database.uri=='bolt://127.0.0.1:18887'
    root=Path(os.environ['GRAPHEN_STUDIO_ROOT'])
    # Reusing an existing UI fixture never resets a corpus. Use a new fixture root for a fresh scenario.
    if not (root/'private/bootstrap-complete').exists():
        with Engine(config) as engine:
            engine.setup()
            with engine._driver.session(database=config.database.name) as session:
                session.run('MATCH (n) DETACH DELETE n').consume()
            engine.setup()
        store=StudioStore(root)
        store.files.write('private/identity.json',json.dumps({'workspace_id':config.workspace_id}).encode())
        store.files.write('private/database-password',config.database_password().encode())
        bootstrap(root)
        os.environ['GRAPHEN_STUDIO_DATABASE_URI']=config.database.uri
        service=ConfigurationService(store)
        generation=service.create_candidate(dict(name='Browser test workspace',embedding=config.embedding.model_dump(),llm=dict(provider='openrouter',model='test/model',api_key='fixture-not-real-key')))
        service.pin_embedding(generation.id,config.embedding.fingerprint);service.promote(generation.id)
    return root


if __name__=='__main__':
    import uvicorn
    root=initialize()
    app=create_app(root,adapter_factory=ModelDoubleAdapter)
    uvicorn.run(app,host='127.0.0.1',port=18301,access_log=False)

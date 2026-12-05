"""Real test-owned Neo4j, deterministic embedding validation, no provider requests."""
import json
from uuid import uuid4
import pytest
from graphen_studio.bootstrap import bootstrap
from graphen_studio.storage import StudioStore
from graphen_studio.configuration import ConfigurationService
from graphen_studio.jobs import JobService
from graphen_studio.sdk_adapter import SDKAdapter
from graphen_studio.worker import Worker
from graphen_sdk.database import SetupError


class SetupAdapter(SDKAdapter):
    def validate_embedding(self): pass  # model double; real SDK schema below


@pytest.mark.parametrize('failure',[None,'auth','plugins','indexes'])
def test_studio_setup_promotion_and_conservative_pin(neo4j_workspace,tmp_path,monkeypatch,failure):
    ws=neo4j_workspace
    store=StudioStore(tmp_path)
    store.files.write('private/identity.json',json.dumps({'workspace_id':ws.config.workspace_id}).encode())
    store.files.write('private/database-password',('wrong-password' if failure=='auth' else ws.config.database_password()).encode())
    bootstrap(tmp_path)
    monkeypatch.setenv('GRAPHEN_STUDIO_DATABASE_URI',ws.config.database.uri)
    service=ConfigurationService(store)
    generation=service.create_candidate(dict(name='Test workspace',embedding=ws.config.embedding.model_dump(),llm=None))
    if failure in ('plugins','indexes'):
        # Fault injection at the SDK capability boundary, with real workspace identity/auth.
        def setup(self):
            self.engine.setup()
            raise SetupError(f'{failure} unavailable')
        monkeypatch.setattr(SetupAdapter,'setup',setup)
    ref=JobService(store).enqueue('setup',{'candidate_id':generation.id},generation.id,str(uuid4()))
    worker=Worker(store,SetupAdapter)
    try: worker.execute(store.jobs.claim_next())
    finally:
        if worker.adapter:worker.adapter.close()
    installation=store.installation()
    assert installation.pinned_embedding_fingerprint==ws.config.embedding.fingerprint
    assert store.jobs.get(ref.job_id).state==('failed' if failure else 'completed')
    assert installation.setup_state==('degraded' if failure else 'ready')
    assert installation.active_generation==(None if failure else generation.id)

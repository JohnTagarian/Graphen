"""Test-only real SDK/Neo4j reports; deterministic models, no paid calls."""
import json
from unittest.mock import patch
from graphen_studio.api.app import create_app
from serve_sdk_fixture import initialize,ModelDoubleAdapter
from serve_query_fixture import seed
from integration.test_studio_version_lifecycle import FixtureModel


class FaultModel(FixtureModel):
    def invoke(self,messages):
        last=messages[-1];content=last.get('content','') if isinstance(last,dict) else last[1]
        try:payload=json.loads(content)
        except (ValueError,TypeError):payload={}
        if payload.get('original_query')=='SIMULATED_PROVIDER_FAILURE':raise RuntimeError('Deterministic test provider unavailable')
        return super().invoke(messages)


class ImpactFixtureAdapter(ModelDoubleAdapter):
    def report(self,**kwargs):
        from graphen_sdk.impact import runner
        with patch.object(runner,'_build_llm',lambda config:FaultModel()):
            return self.engine.impact_report(**kwargs)


if __name__=='__main__':
    import uvicorn
    root=initialize();seed(root)
    uvicorn.run(create_app(root,adapter_factory=ImpactFixtureAdapter),host='127.0.0.1',port=18301,access_log=False)

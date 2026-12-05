"""Acceptance-only model DI; imports installed SDK/Studio, never checkout src."""
import os
from pathlib import Path
from graphen_sdk.ingestion.models import ExtractionDocument
from graphen_studio.api.app import create_app
import json
from unittest.mock import patch
from graphen_studio.sdk_adapter import SDKAdapter
from integration.support import TinyEmbedder


class FixtureModel:
    def bind(self, **kwargs): return self
    def invoke(self, messages):
        from types import SimpleNamespace
        last = messages[-1]
        content = last.get('content', '') if isinstance(last, dict) else last[1]
        try: payload = json.loads(content)
        except (ValueError, TypeError): payload = {}
        if 'selected_evidence' in payload:
            answer = ' '.join(item['text'] + ' [' + item['chunk_id'] + ']' for item in payload['selected_evidence'])
            return SimpleNamespace(content=json.dumps({'parts': [], 'final_answer': answer}))
        return SimpleNamespace(content=json.dumps({'verdict': 'uncertain', 'reason': 'Deterministic comparison'}))


class ModelDoubleAdapter(SDKAdapter):
    def __init__(self, config):
        super().__init__(config)
        from graphen_sdk.retrieval.encoder import QueryEncoder
        self.engine._query_encoder = QueryEncoder(config.embedding, embedder=TinyEmbedder())
    def validate_embedding(self): pass
    def provider_test(self): pass
    def ingest(self, payload):
        from graphen_sdk.versioning import ingestion
        with patch.object(ingestion, 'build_extractor', lambda c: self.extractor_type()), patch.object(ingestion, 'SentenceTransformerEmbedder', lambda c: TinyEmbedder()):
            return super().ingest(payload)
    def query(self, *args, **kwargs):
        from graphen_sdk.retrieval import query
        with patch.object(query, '_build_llm', lambda c: FixtureModel()):
            return super().query(*args, **kwargs)
    def report(self, *args, **kwargs):
        from graphen_sdk.impact import runner
        with patch.object(runner, '_build_llm', lambda c: FixtureModel()):
            return super().report(*args, **kwargs)


class LeaveExtractor:
    def extract(self, text):
        days = '10 days' if '10 days' in text else '15 days'
        return ExtractionDocument.model_validate({
            'entities': [
                {'id': 'policy', 'name': 'Annual leave', 'type': 'Policy', 'evidence_quote': 'Annual leave'},
                {'id': 'days', 'name': days, 'type': 'Entitlement', 'evidence_quote': days},
            ],
            'assertions': [{'head_id': 'policy', 'relation': 'HAS_ENTITLEMENT',
                            'tail_id': 'days', 'evidence_quote': text}],
        })


class AcceptanceAdapter(ModelDoubleAdapter):
    extractor_type = LeaveExtractor


if __name__ == '__main__':
    import uvicorn
    uvicorn.run(create_app(Path(os.environ['GRAPHEN_STUDIO_ROOT']), adapter_factory=AcceptanceAdapter),
                host='0.0.0.0', port=17300, access_log=False)

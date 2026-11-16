"""Deterministic external adapters for the real Neo4j pipeline."""
from graphen_sdk.ingestion.models import ExtractionDocument


class PumpExtractor:
    def __init__(self):
        self.calls = []

    def extract(self, text):
        self.calls.append(text)
        material = "ceramic" if "ceramic" in text else "steel"
        return ExtractionDocument.model_validate({
            "entities": [
                {"id": "pump", "name": "P7", "type": "Pump", "evidence_quote": "P7"},
                {"id": "material", "name": material, "type": "Material", "evidence_quote": material},
            ],
            "assertions": [{"head_id": "pump", "relation": "USES_MATERIAL", "tail_id": "material", "evidence_quote": text}],
        })


class TinyEmbedder:
    def __init__(self, fail_once=False):
        self.fail_once = fail_once

    def embed(self, texts):
        if self.fail_once:
            self.fail_once = False
            raise RuntimeError("temporary embedding failure")
        return [[1.0, 0.0] if "ceramic" in text else [0.0, 1.0] for text in texts]


def ingest(ws, version="v1", text="P7 uses ceramic.", document="pump", extractor=None, embedder=None, extraction_identity="pump-v1"):
    return ws.engine.ingest_document(
        document_id=document, version=version, chunks=[text], source={"uri": f"{document}/{version}.txt"},
        extractor=extractor or PumpExtractor(), embedder=embedder or TinyEmbedder(), extraction_identity=extraction_identity,
    )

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


class TripleExtractor:
    """Parse '; '-separated 'Head/Type RELATION Tail/Type [note]' or 'Name/Type' sentences."""

    def extract(self, text):
        entities, assertions = {}, []
        def entity(token):
            name, kind = token.split("/")
            if (name, kind) not in entities:
                start = text.index(token)
                entities[(name, kind)] = {"id": f"e{len(entities)}", "name": name, "type": kind,
                                          "evidence_quote": name, "start": start, "end": start + len(name)}
            return entities[(name, kind)]["id"]
        for sentence in text.split("; "):
            tokens = sentence.split()
            if len(tokens) == 1:
                entity(tokens[0])
                continue
            assertions.append({"head_id": entity(tokens[0]), "relation": tokens[1], "tail_id": entity(tokens[2]),
                               "evidence_quote": sentence})
        return ExtractionDocument.model_validate({"entities": list(entities.values()), "assertions": assertions})


def ingest_chunks(ws, document, version, chunks):
    return ws.engine.ingest_document(
        document_id=document, version=version, chunks=chunks, source={"uri": f"{document}/{version}.txt"},
        extractor=TripleExtractor(), embedder=TinyEmbedder(), extraction_identity="triple-v1",
    )


def graph_counts(ws):
    with ws.driver.session(database=ws.config.database.name) as session:
        return session.run("""
            CALL () { MATCH (c:Chunk) RETURN count(c) AS chunks }
            CALL () { MATCH (e:Entity) RETURN count(e) AS entities }
            CALL () { MATCH (:Entity)-[a]->(:Entity) RETURN count(a) AS assertions }
            CALL () { MATCH (p:IngestionCheckpoint) RETURN count(p) AS checkpoints }
            CALL () { MATCH (o:ChunkOccurrence) RETURN count(o) AS occurrences }
            CALL () { MATCH (v:DocumentVersion) RETURN count(v) AS versions }
            CALL () { MATCH (d:Document) RETURN count(d) AS documents }
            CALL () { MATCH (s:CorpusSnapshot) RETURN count(s) AS snapshots }
            RETURN chunks, entities, assertions, checkpoints, occurrences, versions, documents, snapshots
        """).single().data()

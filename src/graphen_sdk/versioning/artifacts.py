"""Append-only extracted chunk artifacts; ready historical graphs are never rewritten."""
from dataclasses import dataclass
import math
from ..ingestion.models import ValidatedExtraction
from .identity import identity


@dataclass(frozen=True)
class PreparedArtifact:
    chunk_id: str
    text: str
    pipeline_fingerprint: str
    extraction: ValidatedExtraction
    vectors: dict[str, list[float]]


def prepare_artifact(text, chunk_id, extraction, embedder, config, pipeline_fingerprint) -> PreparedArtifact:
    texts = {text}
    texts.update(f"{e.name} ({e.type})" for e in extraction.entities)
    texts.update(a.triple_text for a in extraction.assertions)
    ordered = sorted(texts)
    vectors = {}
    for offset in range(0, len(ordered), 64):
        batch = ordered[offset:offset + 64]
        encoded = list(embedder.embed(batch))
        if len(encoded) != len(batch):
            raise ValueError("Embedder returned a different number of vectors")
        for item, vector in zip(batch, encoded, strict=True):
            values = [float(v) for v in vector]
            if len(values) != config.embedding.dimension or not all(math.isfinite(v) for v in values) or not any(values):
                raise ValueError("Embedding has invalid dimensions, values or zero norm")
            vectors[item] = values
    return PreparedArtifact(chunk_id, text, pipeline_fingerprint, extraction, vectors)


def write_artifact(tx, artifact: PreparedArtifact) -> None:
    if tx.run("MATCH (c:Chunk {chunk_id:$id}) RETURN c.chunk_id AS id", id=artifact.chunk_id).single():
        return
    tx.run(
        "CREATE (c:Chunk {chunk_id:$id,text:$text,embedding:$vector,content_id:$content,pipeline_fingerprint:$fingerprint})",
        id=artifact.chunk_id, text=artifact.text, vector=artifact.vectors[artifact.text],
        content=identity("content", artifact.text), fingerprint=artifact.pipeline_fingerprint,
    ).consume()
    for entity in sorted(artifact.extraction.entities, key=lambda e: e.entity_key):
        tx.run(
            "MATCH (c:Chunk {chunk_id:$chunk}) MERGE (e:Entity {name:$name,type:$type}) "
            "ON CREATE SET e.embedding=$vector "
            "CREATE (c)-[:MENTIONS {evidence_quote:$quote,evidence_start:$start,evidence_end:$end}]->(e)",
            chunk=artifact.chunk_id, name=entity.name, type=entity.type,
            vector=artifact.vectors[f"{entity.name} ({entity.type})"], quote=entity.evidence_quote, start=entity.start, end=entity.end,
        ).consume()
    by_key = {e.entity_key: e for e in artifact.extraction.entities}
    for assertion in artifact.extraction.assertions:
        head, tail = by_key[assertion.head_key], by_key[assertion.tail_key]
        tx.run(
            "MATCH (h:Entity {name:$head,type:$ht}),(t:Entity {name:$tail,type:$tt}) "
            "CALL apoc.merge.relationship(h,$relation,{assertion_id:$aid,source_chunk_id:$chunk},$properties,t) YIELD rel RETURN rel.assertion_id AS id",
            head=head.name, ht=head.type, tail=tail.name, tt=tail.type, relation=assertion.relation_type,
            aid=assertion.assertion_id, chunk=artifact.chunk_id, properties={
                "evidence_quote": assertion.evidence_quote, "evidence_start": assertion.start, "evidence_end": assertion.end,
                "relation_description": assertion.relation_description, "triple_text": assertion.triple_text,
                "triple_embedding": artifact.vectors[assertion.triple_text], "pipeline_fingerprint": artifact.pipeline_fingerprint,
            },
        ).consume()
    tx.run("MATCH (p:IngestionCheckpoint {chunk_id:$id}) SET p.status='COMPLETE'", id=artifact.chunk_id).consume()

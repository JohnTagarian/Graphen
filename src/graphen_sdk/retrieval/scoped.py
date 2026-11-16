"""View-scoped candidate ranking, seeds, PPR, hints and provenance hydration."""
import json
from .documents import load_documents
from .ppr import rank_chunks, rank_entities


_ELIGIBLE = """
MATCH (:CorpusSnapshot {snapshot_id:$snapshot})-[:SELECTS]->(:DocumentVersion)
      -[:HAS_OCCURRENCE]->(:ChunkOccurrence)-[:OF_ARTIFACT]->(chunk:Chunk)
WITH DISTINCT chunk
"""

_VECTOR = _ELIGIBLE + """
WITH chunk,vector.similarity.cosine(chunk.embedding,$vector) AS score
WHERE $minimum IS NULL OR score >= $minimum
RETURN chunk.chunk_id AS chunk_id,score ORDER BY score DESC,chunk_id LIMIT $limit
"""

_ENTITY = _ELIGIBLE + """
MATCH (chunk)-[:MENTIONS]->(entity:Entity)
WITH DISTINCT entity
WITH entity,vector.similarity.cosine(entity.embedding,$vector) AS score
WHERE $minimum IS NULL OR score >= $minimum
RETURN entity.name AS name,entity.type AS type,score ORDER BY score DESC,name,type LIMIT $limit
"""

_TRIPLE = _ELIGIBLE + """
MATCH (head:Entity)-[assertion]->(tail:Entity)
WHERE assertion.source_chunk_id=chunk.chunk_id AND assertion.triple_embedding IS NOT NULL
WITH DISTINCT assertion,head,tail
WITH assertion,head,tail,2.0*vector.similarity.cosine(assertion.triple_embedding,$vector)-1.0 AS score
WHERE $minimum IS NULL OR score >= $minimum
RETURN assertion.assertion_id AS assertion_id,type(assertion) AS relation,
       head.name AS head,head.type AS head_type,tail.name AS tail,tail.type AS tail_type,score
ORDER BY score DESC,assertion_id LIMIT $limit
"""


def _hydrate(session, view, ranked):
    if not ranked:
        return []
    documents = load_documents(session, [r["chunk_id"] for r in ranked])
    sources = {}
    for row in session.run(
        "MATCH (:CorpusSnapshot {snapshot_id:$snapshot})-[:SELECTS]->(:DocumentVersion)"
        "-[:HAS_OCCURRENCE]->(o:ChunkOccurrence)-[:OF_ARTIFACT]->(c:Chunk) "
        "WHERE c.chunk_id IN $ids RETURN DISTINCT c.chunk_id AS chunk_id,c.content_id AS content_id,"
        "o.occurrence_id AS occurrence_id,o.document_id AS document_id,o.version AS version,"
        "o.input_index AS input_index,o.source_json AS source_json "
        "ORDER BY chunk_id,document_id,version,input_index",
        snapshot=view.snapshot.snapshot_id, ids=list(documents),
    ):
        entry = sources.setdefault(row["chunk_id"], {"content_id": row["content_id"], "sources": []})
        entry["sources"].append({
            "occurrence_id": row["occurrence_id"], "document_id": row["document_id"], "version": row["version"],
            "input_index": row["input_index"], "source": json.loads(row["source_json"]),
        })
    return [{**documents[r["chunk_id"]], **sources[r["chunk_id"]], **r} for r in ranked if r["chunk_id"] in sources]


def scoped_vector_retrieve(session, config, *, view, query, top_k, encode):
    ranked = [
        {**dict(row), "score": float(row["score"]), "rank": rank, "score_kind": "cosine"}
        for rank, row in enumerate(session.run(_VECTOR, snapshot=view.snapshot.snapshot_id, vector=encode(query), minimum=config.retrieval.vector.min_score, limit=top_k), 1)
    ]
    return _hydrate(session, view, ranked), {"tool": "vector", "snapshot_id": view.snapshot.snapshot_id, "candidate_count": len(ranked), "search": "eligible_exact_cosine"}


def _select_seeds(session, config, view, vector):
    graph = config.retrieval.graph
    query = {"triple": _TRIPLE, "entity": _ENTITY, "chunk": _VECTOR}[graph.seed_mode]
    selected = [dict(row) for row in session.run(query, snapshot=view.snapshot.snapshot_id, vector=vector, minimum=graph.min_seed_score, limit=graph.seed_k)]
    references = {}
    for row in selected:
        if graph.seed_mode == "chunk":
            references[("chunk", row["chunk_id"])] = {"kind": "chunk", "chunk_id": row["chunk_id"]}
        elif graph.seed_mode == "entity":
            references[(row["name"], row["type"])] = {"kind": "entity", "name": row["name"], "type": row["type"]}
        else:
            for prefix in ("head", "tail"):
                key = (row[prefix], row[f"{prefix}_type"])
                references[key] = {"kind": "entity", "name": key[0], "type": key[1]}
    return list(references.values()), {"mode": graph.seed_mode, "selected": selected}


def scoped_graph_retrieve(session, config, *, view, query, top_k, encode, projections):
    seeds, seed_trace = _select_seeds(session, config, view, encode(query))
    trace = {"tool": "graph", "snapshot_id": view.snapshot.snapshot_id, "seed": seed_trace}
    if not seeds:
        return [], {**trace, "abort_reason": "no_seeds", "projection": None, "ppr_entities": []}
    settings = config.retrieval.graph
    with projections.use(session, view) as projection:
        kwargs = dict(graph_name=projection["name"], source_refs=seeds, damping=settings.damping, max_iterations=settings.max_iterations)
        ranked = rank_chunks(session, **kwargs, top_k=top_k)
        entities = rank_entities(session, **kwargs, top_k=settings.top_k_entities_in_trace)
        rows = _hydrate(session, view, ranked)
    return rows, {**trace, "projection": projection, "ppr_entities": entities, "candidate_count": len(rows)}


def scoped_relation_hints(session, config, view):
    limit = config.retrieval.agent.max_relation_hints
    if limit == 0:
        return {}
    rows = session.run(_ELIGIBLE + """
        MATCH (:Entity)-[assertion]->(:Entity) WHERE assertion.source_chunk_id=chunk.chunk_id
        WITH DISTINCT assertion
        WITH type(assertion) AS id,min(assertion.relation_description) AS description,count(*) AS n
        RETURN id,description ORDER BY n DESC,id LIMIT $limit
    """, snapshot=view.snapshot.snapshot_id, limit=limit)
    return {row["id"]: row["description"] or row["id"] for row in rows}

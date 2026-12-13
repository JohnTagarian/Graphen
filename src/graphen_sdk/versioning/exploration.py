"""Read-only graph exploration. Pin the selected immutable version IDs once per read."""
from pydantic import TypeAdapter

from ..database import _check_metadata, SetupError
from ..retrieval.documents import load_documents
from .errors import SnapshotNotFound, VersionNotFound, VersionNotReady
from .identity import identity, version_identity
from .models import Identifier
from .store import require_versioning


_identifier = TypeAdapter(Identifier).validate_python

_OCCURRENCES = """
UNWIND $ids AS vid
MATCH (v:DocumentVersion {id: vid})-[:HAS_OCCURRENCE]->(o:ChunkOccurrence)-[:OF_ARTIFACT]->(c:Chunk)
"""
_ENTITIES = _OCCURRENCES + """
MATCH (c)-[:MENTIONS]->(e:Entity)
WITH DISTINCT e
"""
_EDGES = """
MATCH (focus:Entity {name:$name, type:$kind})-[a]-(other:Entity)
WHERE a.source_chunk_id IS NOT NULL AND ($relation = '' OR type(a) = $relation)
MATCH (v:DocumentVersion)-[:HAS_OCCURRENCE]->(o:ChunkOccurrence)-[:OF_ARTIFACT]->(c:Chunk)
WHERE c.chunk_id = a.source_chunk_id AND v.id IN $ids
WITH DISTINCT a, o, startNode(a) AS h, endNode(a) AS t
"""


def _page(limit, offset):
    if type(limit) is not int or not 1 <= limit <= 100:
        raise ValueError("limit must be between 1 and 100")
    if type(offset) is not int or not 0 <= offset < 2**63:
        raise ValueError("offset must be a nonnegative 64-bit integer")


def _read(engine, callback):
    require_versioning(engine.config)

    def checked(tx):
        # Engine.setup() can write schema and metadata, even on a catalog read.
        if _check_metadata(tx, engine.config) is None:
            raise SetupError("Workspace needs setup")
        return callback(tx)

    with engine._get_driver().session(database=engine.config.database.name) as session:
        return session.execute_read(checked)


def _selection(tx, snapshot_id):
    if snapshot_id is None:
        return tx.run("""
            MATCH (d:Document)-[:HAS_VERSION]->(v:DocumentVersion {status:'ready'})
            WHERE d.current_version = v.version
            RETURN collect(DISTINCT v.id) AS ids
        """).single()["ids"]
    row = tx.run("""
        MATCH (s:CorpusSnapshot {snapshot_id:$sid})
        OPTIONAL MATCH (s)-[:SELECTS]->(v:DocumentVersion {status:'ready'})
        RETURN s.snapshot_id AS sid, collect(DISTINCT v.id) AS ids
    """, sid=snapshot_id).single()
    if row is None:
        raise SnapshotNotFound(f"Unknown corpus snapshot: {snapshot_id}")
    return row["ids"]


def graph_statistics(engine, snapshot_id):
    if snapshot_id is not None:
        snapshot_id = _identifier(snapshot_id)

    def read(tx):
        ids = _selection(tx, snapshot_id)
        counts = tx.run(_OCCURRENCES + """
            RETURN count(DISTINCT c) AS chunks, count(o) AS occurrences
        """, ids=ids).single()
        types = tx.run(_ENTITIES + """
            RETURN e.type AS name, count(*) AS count ORDER BY count DESC, name
        """, ids=ids).data()
        relations = tx.run("""
            MATCH (:Entity)-[a]->(:Entity)
            WHERE EXISTS {
                MATCH (v:DocumentVersion)-[:HAS_OCCURRENCE]->(:ChunkOccurrence)-[:OF_ARTIFACT]->(c:Chunk)
                WHERE c.chunk_id = a.source_chunk_id AND v.id IN $ids
            }
            RETURN type(a) AS name, count(*) AS count ORDER BY count DESC, name
        """, ids=ids).data()
        return dict(counts, documents=len(ids), entity_types=types, relations=relations,
                    entities=sum(t["count"] for t in types), assertions=sum(r["count"] for r in relations))

    return _read(engine, read)


def explore_graph(engine, snapshot_id, q, entity_type, name, kind, relation, limit, offset):
    _page(limit, offset)
    if snapshot_id is not None:
        snapshot_id = _identifier(snapshot_id)
    if not all(isinstance(value, str) for value in (q, entity_type, name, kind, relation)):
        raise ValueError("Search and focus fields must be strings")
    if bool(name) != bool(kind):
        raise ValueError("Choose both name and kind for an explicit focus")

    def read(tx):
        ids = _selection(tx, snapshot_id)
        search = _ENTITIES + """
            WHERE ($entity_type = '' OR e.type = $entity_type) AND toLower(e.name) CONTAINS toLower($q)
        """
        params = dict(ids=ids, q=q, entity_type=entity_type)
        total = tx.run(search + "RETURN count(*) AS total", **params).single()["total"]
        items = tx.run(search + """
            RETURN e.name AS name, e.type AS type
            ORDER BY toLower(name), name, type SKIP $offset LIMIT $limit
        """, **params, offset=offset, limit=limit).data()
        focus = items[0] if items else None
        if name:
            selected = tx.run(_ENTITIES + """
                WHERE e.name = $name AND e.type = $kind
                RETURN e.name AS name, e.type AS type
            """, ids=ids, name=name, kind=kind).single()
            focus = dict(selected) if selected else None
        result = dict(items=items, total=total, focus=focus, edges=[], edge_total=0)
        if focus:
            params = dict(ids=ids, name=focus["name"], kind=focus["type"], relation=relation)
            result["edge_total"] = tx.run(_EDGES + "RETURN count(*) AS total", **params).single()["total"]
            result["edges"] = tx.run(_EDGES + """
                RETURN h.name AS head, h.type AS head_type, type(a) AS relation,
                       t.name AS tail, t.type AS tail_type, a.evidence_quote AS evidence_quote,
                       o.document_id AS document_id, o.version AS version, o.input_index AS input_index
                ORDER BY relation, head, head_type, tail, tail_type, document_id, version, input_index, a.assertion_id
                LIMIT 40
            """, **params).data()
        return result

    return _read(engine, read)


def inspect_document(engine, document_id, version, limit, offset):
    _page(limit, offset)
    document_id, version = _identifier(document_id), _identifier(version)
    vid = version_identity(document_id, version)

    def read(tx):
        row = tx.run("""
            MATCH (v:DocumentVersion {id:$vid})
            OPTIONAL MATCH (v)-[:HAS_OCCURRENCE]->(o:ChunkOccurrence)
            RETURN v.status AS status, count(o) AS total
        """, vid=vid).single()
        if row is None:
            raise VersionNotFound(f"Unknown document version: {document_id}/{version}")
        if row["status"] != "ready":
            raise VersionNotReady(f"Document version is not ready: {document_id}/{version}")
        page = tx.run(_OCCURRENCES + """
            RETURN o.input_index AS input_index, c.chunk_id AS chunk_id
            ORDER BY input_index SKIP $offset LIMIT $limit
        """, ids=[vid], limit=limit, offset=offset).data()
        documents = load_documents(tx, list(dict.fromkeys(item["chunk_id"] for item in page)))
        items = [{**item, **documents[item["chunk_id"]]} for item in page]
        return dict(document_id=document_id, version=version, items=items, total=row["total"])

    return _read(engine, read)


# Bind (v, c, e) to selected versions, their chunks and the entities those chunks mention.
# degree counts distinct selected assertions: a source chunk mentions both endpoints,
# so an assertion incident to e is selected exactly when its source is one of e's chunks.
_STATS = """
WITH e, collect(DISTINCT c.chunk_id) AS chunks, collect(DISTINCT v.document_id) AS documents
CALL (e, chunks) {
    OPTIONAL MATCH (e)-[a]-(:Entity) WHERE a.source_chunk_id IN chunks
    RETURN count(DISTINCT a) AS degree, count(DISTINCT CASE WHEN type(a) = $rank_relation THEN a END) AS matching
}
WITH e, degree, size(chunks) AS mentions, documents
WHERE $rank_relation = '' OR matching > 0
"""
_ALL_STATS = """
UNWIND $ids AS vid
MATCH (v:DocumentVersion {id: vid})-[:HAS_OCCURRENCE]->(:ChunkOccurrence)-[:OF_ARTIFACT]->(c:Chunk)-[:MENTIONS]->(e:Entity)
WHERE $entity_type = '' OR e.type = $entity_type
""" + _STATS
_SELECTED_SOURCE = """
EXISTS {
    MATCH (:Chunk {chunk_id: a.source_chunk_id})<-[:OF_ARTIFACT]-(:ChunkOccurrence)<-[:HAS_OCCURRENCE]-(sv:DocumentVersion)
    WHERE sv.id IN $ids
}
"""
_RANKED = """
RETURN e.name AS name, e.type AS type, degree, mentions, size(documents) AS documents
ORDER BY degree DESC, mentions DESC, name, type LIMIT $fetch
"""


def _node(row):
    return dict(id=identity("entity", [row["name"], row["type"]]), name=row["name"], type=row["type"],
                degree=row["degree"], mentions=row["mentions"], documents=row["documents"])


def graph_overview(engine, snapshot_id, limit):
    if type(limit) is not int or not 1 <= limit <= 100:
        raise ValueError("limit must be between 1 and 100")
    if snapshot_id is not None:
        snapshot_id = _identifier(snapshot_id)

    def read(tx):
        ids = _selection(tx, snapshot_id)
        row = tx.run(_ALL_STATS + """
            WITH e.name AS name, e.type AS type, degree, mentions, documents
            ORDER BY degree DESC, mentions DESC, name, type
            WITH collect({name: name, type: type, degree: degree, mentions: mentions, documents: documents}) AS ranked
            CALL (ranked) {
                UNWIND ranked AS r
                WITH r WHERE size(r.documents) > 1
                WITH r ORDER BY size(r.documents) DESC, r.degree DESC, r.name, r.type LIMIT $limit
                RETURN collect(r) AS bridges
            }
            RETURN ranked[0..$limit] AS top, bridges, size([r IN ranked WHERE r.degree = 0]) AS isolated
        """, ids=ids, entity_type="", rank_relation="", limit=limit).single()
        documents = tx.run("""
            UNWIND $ids AS vid
            MATCH (d:Document)-[:HAS_VERSION]->(v:DocumentVersion {id: vid})
            CALL (v) {
                OPTIONAL MATCH (v)-[:HAS_OCCURRENCE]->(:ChunkOccurrence)-[:OF_ARTIFACT]->(c:Chunk)
                WITH DISTINCT c
                OPTIONAL MATCH (c)-[:MENTIONS]->(e:Entity)
                OPTIONAL MATCH (e)-[a]->(:Entity) WHERE a.source_chunk_id = c.chunk_id
                RETURN count(DISTINCT c) AS chunks, count(DISTINCT e) AS entities, count(DISTINCT a) AS assertions
            }
            RETURN v.document_id AS document_id, v.version AS version, d.title AS title, chunks, entities, assertions
            ORDER BY document_id
        """, ids=ids).data()
        types = tx.run(_ENTITIES + """
            RETURN e.type AS name, count(*) AS count ORDER BY count DESC, name
        """, ids=ids).data()
        relations = tx.run(_OCCURRENCES + """
            WITH DISTINCT c
            MATCH (c)-[:MENTIONS]->(:Entity)-[a]->(:Entity) WHERE a.source_chunk_id = c.chunk_id
            WITH DISTINCT a
            RETURN type(a) AS name, count(*) AS count ORDER BY count DESC, name
        """, ids=ids).data()
        return dict(
            top_entities=[_node({**r, "documents": len(r["documents"])}) for r in row["top"]],
            bridges=[dict(id=identity("entity", [r["name"], r["type"]]), name=r["name"], type=r["type"],
                          documents=sorted(r["documents"]), degree=r["degree"]) for r in row["bridges"]],
            documents=documents, isolated_entities=row["isolated"], entity_types=types, relations=relations,
        )

    return _read(engine, read)


def graph_subgraph(engine, snapshot_id, name, kind, entity_type, relation, limit):
    if type(limit) is not int or not 1 <= limit <= 150:
        raise ValueError("limit must be between 1 and 150")
    if snapshot_id is not None:
        snapshot_id = _identifier(snapshot_id)
    if not all(isinstance(value, str) for value in (name, kind, entity_type, relation)):
        raise ValueError("Focus and filter fields must be strings")
    if bool(name) != bool(kind):
        raise ValueError("Choose both name and kind for an explicit focus")

    def read(tx):
        ids = _selection(tx, snapshot_id)
        if name:
            focus = tx.run("""
                MATCH (v:DocumentVersion)-[:HAS_OCCURRENCE]->(:ChunkOccurrence)-[:OF_ARTIFACT]->(c:Chunk)
                      -[:MENTIONS]->(e:Entity {name: $name, type: $kind})
                WHERE v.id IN $ids
            """ + _STATS + _RANKED, ids=ids, name=name, kind=kind, rank_relation="", fetch=1).data()
            if not focus:
                return dict(nodes=[], edges=[], truncated=False)
            neighbours = tx.run("""
                MATCH (focus:Entity {name: $name, type: $kind})-[a]-(e:Entity)
                WHERE e <> focus AND a.source_chunk_id IS NOT NULL
                  AND ($relation = '' OR type(a) = $relation) AND ($entity_type = '' OR e.type = $entity_type)
                  AND """ + _SELECTED_SOURCE + """
                WITH DISTINCT e
                MATCH (v:DocumentVersion)-[:HAS_OCCURRENCE]->(:ChunkOccurrence)-[:OF_ARTIFACT]->(c:Chunk)-[:MENTIONS]->(e)
                WHERE v.id IN $ids
            """ + _STATS + _RANKED, ids=ids, name=name, kind=kind, relation=relation, entity_type=entity_type,
                rank_relation="", fetch=limit).data()
            rows, truncated = focus + neighbours[:limit - 1], len(neighbours) > limit - 1
        else:
            rows = tx.run(_ALL_STATS + _RANKED, ids=ids, entity_type=entity_type, rank_relation=relation, fetch=limit + 1).data()
            rows, truncated = rows[:limit], len(rows) > limit
        nodes = [_node(row) for row in rows]
        edges = tx.run("""
            UNWIND $keys AS key
            MATCH (n:Entity {name: key[0], type: key[1]})
            WITH collect(n) AS nodes
            UNWIND nodes AS h
            MATCH (h)-[a]->(t:Entity)
            WHERE t IN nodes AND a.source_chunk_id IS NOT NULL AND ($relation = '' OR type(a) = $relation)
              AND """ + _SELECTED_SOURCE + """
            WITH h, t, type(a) AS relation, count(DISTINCT a) AS count, collect(DISTINCT a.evidence_quote) AS quotes
            RETURN h.name AS head, h.type AS head_type, relation, t.name AS tail, t.type AS tail_type, count, quotes
            ORDER BY head, head_type, relation, tail, tail_type
        """, ids=ids, keys=[[n["name"], n["type"]] for n in nodes], relation=relation).data()
        result = []
        for edge in edges:
            source = identity("entity", [edge["head"], edge["head_type"]])
            target = identity("entity", [edge["tail"], edge["tail_type"]])
            result.append(dict(id=identity("edge", [source, edge["relation"], target]), source=source, target=target,
                               relation=edge["relation"], count=edge["count"],
                               evidence=sorted({q for q in edge["quotes"] if q})[:3]))
        return dict(nodes=nodes, edges=result, truncated=truncated)

    return _read(engine, read)

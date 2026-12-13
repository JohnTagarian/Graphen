"""Engine-owned, bounded GDS projections with in-flight view pinning."""
from collections import OrderedDict
from contextlib import contextmanager
from threading import RLock
import uuid
from ..versioning.errors import WorkspaceBusy
from ..versioning.identity import identity


_PROJECT = """
MATCH (:CorpusSnapshot {snapshot_id:$snapshot})-[:SELECTS]->(:DocumentVersion)
      -[:HAS_OCCURRENCE]->(:ChunkOccurrence)-[:OF_ARTIFACT]->(chunk:Chunk)
WITH collect(DISTINCT chunk) AS chunks
UNWIND chunks AS c
OPTIONAL MATCH (c)-[:MENTIONS]->(entity:Entity)
WITH chunks,collect(DISTINCT entity) AS entities
WITH chunks+entities AS nodes,[c IN chunks | c.chunk_id] AS allowed_ids
UNWIND nodes AS source
OPTIONAL MATCH (source)-[r]->(target)
WHERE target IN nodes AND ((type(r)='MENTIONS' AND source:Chunk) OR r.source_chunk_id IN allowed_ids)
WITH source,target,r,CASE WHEN r IS NULL THEN 'ISOLATED' ELSE type(r) END AS projected_type
WITH gds.graph.project($graph_name,source,target,
    {sourceNodeLabels:labels(source),
     targetNodeLabels:CASE WHEN target IS NULL THEN [] ELSE labels(target) END,
     relationshipType:projected_type},
    {undirectedRelationshipTypes:['*']}) AS graph
RETURN graph.graphName AS name,graph.nodeCount AS node_count,graph.relationshipCount AS relationship_count
"""


def create_projection(session, name, view):
    row = session.run(_PROJECT, snapshot=view.snapshot.snapshot_id, graph_name=name).single()
    if row is None:
        raise RuntimeError("Cannot project an empty corpus view")
    return dict(row)


def drop_projection(session, name):
    session.run("CALL gds.graph.drop($name,false) YIELD graphName RETURN graphName", name=name).consume()


def projection_exists(session, name):
    row = session.run("CALL gds.graph.exists($name) YIELD exists RETURN exists", name=name).single()
    return bool(row and row["exists"])


def snapshot_generation(session, snapshot_id):
    row = session.run("MATCH (s:CorpusSnapshot {snapshot_id:$id}) RETURN s.generation AS generation", id=snapshot_id).single()
    return row["generation"] if row else None


class ScopedProjectionCache:
    def __init__(self, max_views=4):
        if not isinstance(max_views, int) or max_views < 1:
            raise ValueError("max_views must be positive")
        self.max_views = max_views
        self._instance = uuid.uuid4().hex
        self._entries = OrderedDict()
        self._lock = RLock()

    @contextmanager
    def use(self, session, view):
        # A deleted snapshot recreated with the same ID gets a new generation, hence a new projection.
        key = (view.snapshot.snapshot_id, view.embedding_fingerprint, snapshot_generation(session, view.snapshot.snapshot_id))
        with self._lock:
            if key not in self._entries:
                if len(self._entries) >= self.max_views:
                    available = next((k for k, v in self._entries.items() if v["pins"] == 0), None)
                    if available is None:
                        raise WorkspaceBusy("All scoped projections are in use")
                    old = self._entries[available]
                    drop_projection(session, old["projection"]["name"])
                    del self._entries[available]
                name = f"graphen_v3_{self._instance}_{identity('view', list(key))[5:25]}"
                projection = create_projection(session, name, view)
                self._entries[key] = {"projection": projection, "pins": 0}
            entry = self._entries[key]
            if entry["pins"] == 0 and not projection_exists(session, entry["projection"]["name"]):
                entry["projection"] = create_projection(session, entry["projection"]["name"], view)
            entry["pins"] += 1
            self._entries.move_to_end(key)
        try:
            yield dict(entry["projection"])
        finally:
            with self._lock:
                entry["pins"] -= 1
                if entry.get("retired") and entry["pins"] == 0:
                    _drop_quietly(session, entry["projection"]["name"])

    def discard(self, session, snapshot_ids):
        """Forget projections of deleted snapshots; pinned ones are dropped when released."""
        ids = set(snapshot_ids)
        with self._lock:
            for key in [k for k in self._entries if k[0] in ids]:
                entry = self._entries.pop(key)
                entry["retired"] = True
                if entry["pins"] == 0:
                    _drop_quietly(session, entry["projection"]["name"])

    def close(self, session):
        with self._lock:
            if any(v["pins"] for v in self._entries.values()):
                raise WorkspaceBusy("Cannot close projections while queries are using them")
            for entry in self._entries.values():
                drop_projection(session, entry["projection"]["name"])
            self._entries.clear()


def _drop_quietly(session, name):
    try:
        drop_projection(session, name)
    except Exception:
        pass  # Retired projections are unreachable; only GDS memory is at stake.

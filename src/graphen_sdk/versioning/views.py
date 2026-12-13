"""Atomic current selections and immutable graph-backed corpus manifests."""
from pydantic import TypeAdapter
from .errors import VersionConflict, VersionNotFound, VersionNotReady, SnapshotNotFound
from .identity import identity, version_identity, normalize_json
from .models import Identifier, CorpusSnapshot, CorpusView, ActivationReceipt
from .store import require_versioning, utcnow


def _selection_lock(tx):
    # This write acquires a Neo4j lock before reading any current pointers.
    tx.run("MATCH (m:SDKMeta {key:'root'}) SET m.selection_guard=coalesce(m.selection_guard,0)+1").consume()


def _current_versions(tx):
    return {row["document"]: row["version"] for row in tx.run(
        "MATCH (d:Document) WHERE d.current_version IS NOT NULL "
        "RETURN d.document_id AS document,d.current_version AS version"
    )}


def _capture(tx, config, versions):
    manifests = {}
    for document, version in sorted(versions.items()):
        row = tx.run("MATCH (v:DocumentVersion {id:$id}) RETURN v.status AS status,v.manifest_id AS manifest", id=version_identity(document, version)).single()
        if row is None:
            raise VersionNotFound(f"Unknown document version: {document}/{version}")
        if row["status"] != "ready":
            raise VersionNotReady(f"Document version is not ready: {document}/{version}")
        manifests[document] = row["manifest"]
    snapshot = CorpusSnapshot(
        snapshot_id=identity("snapshot", [config.workspace_id, config.embedding.fingerprint, versions, manifests]),
        versions=versions, manifest_ids=manifests,
    )
    # generation distinguishes a snapshot recreated after deletion, so cached projections are never reused.
    tx.run("MERGE (s:CorpusSnapshot {snapshot_id:$id}) ON CREATE SET s.record_json=$json,s.generation=randomUUID()", id=snapshot.snapshot_id, json=snapshot.model_dump_json()).consume()
    for document, version in sorted(versions.items()):
        tx.run(
            "MATCH (s:CorpusSnapshot {snapshot_id:$sid}),(v:DocumentVersion {id:$vid}) MERGE (s)-[:SELECTS]->(v)",
            sid=snapshot.snapshot_id, vid=version_identity(document, version),
        ).consume()
    return snapshot


def load_snapshot(driver, config, snapshot_id):
    require_versioning(config)
    snapshot_id = TypeAdapter(Identifier).validate_python(snapshot_id)
    with driver.session(database=config.database.name) as session:
        row = session.run("MATCH (s:CorpusSnapshot {snapshot_id:$id}) RETURN s.record_json AS record", id=snapshot_id).single()
    if row is None:
        raise SnapshotNotFound(f"Unknown corpus snapshot: {snapshot_id}")
    return CorpusSnapshot.model_validate_json(row["record"])


def resolve_view(driver, config, *, snapshot_id=None, versions=None):
    if snapshot_id is not None and versions is not None:
        raise ValueError("Choose snapshot_id or versions, not both")
    require_versioning(config)
    if snapshot_id is not None:
        snapshot = load_snapshot(driver, config, snapshot_id)
    else:
        overrides = TypeAdapter(dict[Identifier, Identifier]).validate_python(normalize_json({} if versions is None else versions))
        def capture(tx):
            _selection_lock(tx)
            selected = _current_versions(tx)
            selected.update(overrides)
            return _capture(tx, config, selected)
        with driver.session(database=config.database.name) as session:
            snapshot = session.execute_write(capture)
    return CorpusView(snapshot=snapshot, embedding_fingerprint=config.embedding.fingerprint)


def activate_document(driver, config, document_id, version, *, expected_current):
    require_versioning(config)
    document_id = TypeAdapter(Identifier).validate_python(document_id)
    version = TypeAdapter(Identifier).validate_python(version)
    if expected_current is not None:
        expected_current = TypeAdapter(Identifier).validate_python(expected_current)
    def activate(tx):
        _selection_lock(tx)
        current = _current_versions(tx)
        previous = current.get(document_id)
        if previous != expected_current:
            raise VersionConflict("Current version changed; refresh selection before activating")
        before = _capture(tx, config, current)
        after_versions = {**current, document_id: version}
        after = _capture(tx, config, after_versions)
        tx.run("MATCH (d:Document {document_id:$id}) SET d.current_version=$version,d.updated_at=$now", id=document_id, version=version, now=utcnow()).consume()
        return ActivationReceipt(document_id=document_id, previous_version=previous, current_version=version, before_snapshot_id=before.snapshot_id, after_snapshot_id=after.snapshot_id)
    with driver.session(database=config.database.name) as session:
        return session.execute_write(activate)

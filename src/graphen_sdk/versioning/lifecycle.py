"""Editable document metadata and fenced, resumable deletion of stored versions."""
import unicodedata
from pydantic import TypeAdapter
from .catalog import SUMMARY
from .errors import VersionConflict, VersionIsCurrent, VersionNotFound
from .identity import version_identity
from .locks import publication_lease
from .models import Identifier, DocumentSummary, DeactivationReceipt, DeletionReceipt, DocumentVersionRecord
from .store import require_versioning, utcnow
from .views import _selection_lock, _current_versions, _capture


_identifier = TypeAdapter(Identifier).validate_python
_BATCH = 200  # occurrences per deletion transaction


def _text(value, field, maximum):
    if value is None:
        return None
    if not isinstance(value, str):
        raise ValueError(f"{field} must be a string or None")
    value = unicodedata.normalize("NFC", value.strip())
    if len(value) > maximum:
        raise ValueError(f"{field} must be at most {maximum} characters")
    return value or None


def _tags(value):
    if value is None:
        return []
    if isinstance(value, str) or not isinstance(value, (list, tuple)):
        raise ValueError("tags must be a list of strings")
    tags = []
    for tag in value:
        if not isinstance(tag, str):
            raise ValueError("tags must be strings")
        tag = unicodedata.normalize("NFC", tag.strip())
        if len(tag) > 40:
            raise ValueError("Each tag must be at most 40 characters")
        if tag and tag not in tags:
            tags.append(tag)
    if len(tags) > 20:
        raise ValueError("At most 20 tags are allowed")
    return tags


def document_metadata(*, title=..., description=..., tags=...) -> dict:
    """Validate and normalize only the passed fields; None or blank clears a value."""
    changes = {}
    if title is not ...:
        changes["title"] = _text(title, "title", 200)
    if description is not ...:
        changes["description"] = _text(description, "description", 2000)
    if tags is not ...:
        changes["tags"] = _tags(tags) or None
    return changes


def update_document(engine, document_id, *, title=..., description=..., tags=...):
    document_id = _identifier(document_id)
    changes = document_metadata(title=title, description=description, tags=tags)
    require_versioning(engine.config)
    engine.setup()
    def write(tx):
        # SET += with a null value removes that property.
        row = tx.run("MATCH (d:Document {document_id:$id}) SET d += $changes,d.updated_at=$now" + SUMMARY,
                     id=document_id, changes=changes, now=utcnow()).single()
        if row is None:
            raise VersionNotFound(f"Unknown document: {document_id}")
        return DocumentSummary(**dict(row))
    with publication_lease(engine._driver, engine.config) as lease:
        return lease.write(write)


def deactivate_document(engine, document_id, *, expected_current):
    """Remove a document from the current selection; its versions and data are kept."""
    document_id = _identifier(document_id)
    if expected_current is not None:
        expected_current = _identifier(expected_current)
    config = engine.config
    require_versioning(config)
    engine.setup()
    def deactivate(tx):
        _selection_lock(tx)
        if tx.run("MATCH (d:Document {document_id:$id}) RETURN d.document_id AS id", id=document_id).single() is None:
            raise VersionNotFound(f"Unknown document: {document_id}")
        current = _current_versions(tx)
        previous = current.get(document_id)
        if previous is None or previous != expected_current:
            raise VersionConflict("Current version changed or nothing is current; refresh selection before deactivating")
        before = _capture(tx, config, current)
        after = _capture(tx, config, {k: v for k, v in current.items() if k != document_id})
        tx.run("MATCH (d:Document {document_id:$id}) REMOVE d.current_version SET d.updated_at=$now", id=document_id, now=utcnow()).consume()
        return DeactivationReceipt(document_id=document_id, previous_version=previous, before_snapshot_id=before.snapshot_id, after_snapshot_id=after.snapshot_id)
    with publication_lease(engine._driver, config) as lease:
        return lease.write(deactivate)


def _bump(tx):
    tx.run("MATCH (m:SDKMeta {key:'root'}) SET m.corpus_revision=coalesce(m.corpus_revision,0)+1").consume()


def _retire(tx, document_id, versions):
    """Remove every snapshot selecting the versions and hide them from new selections."""
    vids = [version_identity(document_id, v) for v in versions]
    snapshots = [row["id"] for row in tx.run(
        "MATCH (s:CorpusSnapshot)-[:SELECTS]->(v:DocumentVersion) WHERE v.id IN $vids "
        "RETURN DISTINCT s.snapshot_id AS id ORDER BY id", vids=vids)]
    tx.run("MATCH (s:CorpusSnapshot) WHERE s.snapshot_id IN $ids DETACH DELETE s", ids=snapshots).consume()
    # A deleting version is not ready, so no new snapshot, query or inspection can select it.
    tx.run("MATCH (v:DocumentVersion) WHERE v.id IN $vids SET v.status='deleting'", vids=vids).consume()
    _bump(tx)
    return sorted(versions), vids, snapshots


def _sweep(tx, vids):
    """Delete one bounded batch of occurrences and, atomically, the artifacts they no longer share."""
    row = tx.run("""
        UNWIND $vids AS vid
        MATCH (:DocumentVersion {id:vid})-[:HAS_OCCURRENCE]->(o:ChunkOccurrence)
        WITH o LIMIT $batch
        OPTIONAL MATCH (o)-[:OF_ARTIFACT]->(c:Chunk)
        WITH collect(DISTINCT o) AS occurrences, collect(DISTINCT c.chunk_id) AS chunks
        FOREACH (o IN occurrences | DETACH DELETE o)
        RETURN size(occurrences) AS removed, chunks
    """, vids=vids, batch=_BATCH).single()
    counts = dict(occurrences=row["removed"], chunks=0, assertions=0, entities=0)
    orphans = tx.run("""
        UNWIND $ids AS id
        MATCH (c:Chunk {chunk_id:id}) WHERE NOT EXISTS { (c)<-[:OF_ARTIFACT]-(:ChunkOccurrence) }
        RETURN collect(c.chunk_id) AS ids
    """, ids=row["chunks"]).single()["ids"]
    if not orphans:
        return counts
    # Assertion endpoints are always entities mentioned by their source chunk.
    entities = tx.run("""
        UNWIND $ids AS id
        MATCH (:Chunk {chunk_id:id})-[:MENTIONS]->(e:Entity)
        RETURN DISTINCT e.name AS name, e.type AS type
    """, ids=orphans).data()
    counts["assertions"] = tx.run("""
        UNWIND $ids AS id
        MATCH (:Chunk {chunk_id:id})-[:MENTIONS]->(:Entity)-[a]-(:Entity)
        WHERE a.source_chunk_id = id
        WITH DISTINCT a
        DELETE a
        RETURN count(*) AS removed
    """, ids=orphans).single()["removed"]
    counts["chunks"] = tx.run("""
        UNWIND $ids AS id
        MATCH (c:Chunk {chunk_id:id})
        OPTIONAL MATCH (p:IngestionCheckpoint {chunk_id:id})
        DETACH DELETE c, p
        RETURN count(*) AS removed
    """, ids=orphans).single()["removed"]
    counts["entities"] = tx.run("""
        UNWIND $rows AS row
        MATCH (e:Entity {name:row.name, type:row.type})
        WHERE NOT (e)<-[:MENTIONS]-(:Chunk) AND NOT (e)-[]-(:Entity)
        DETACH DELETE e
        RETURN count(*) AS removed
    """, rows=entities).single()["removed"]
    _bump(tx)
    return counts


def _finish(tx, document_id, vids):
    # Unpublished items (failed or interrupted) may leave a checkpoint without a chunk.
    chunks = {item.chunk_id for row in tx.run("MATCH (v:DocumentVersion) WHERE v.id IN $vids RETURN v.record_json AS record", vids=vids)
              for item in DocumentVersionRecord.model_validate_json(row["record"]).outcomes if item.chunk_id}
    tx.run("""
        UNWIND $ids AS id
        MATCH (p:IngestionCheckpoint {chunk_id:id}) WHERE NOT EXISTS { MATCH (:Chunk {chunk_id:id}) }
        DELETE p
    """, ids=sorted(chunks)).consume()
    tx.run("MATCH (v:DocumentVersion) WHERE v.id IN $vids DETACH DELETE v", vids=vids).consume()
    row = tx.run("MATCH (d:Document {document_id:$id}) RETURN COUNT { (d)-[:HAS_VERSION]->() } AS remaining", id=document_id).single()
    deleted = row is None or row["remaining"] == 0
    if deleted:
        tx.run("MATCH (d:Document {document_id:$id}) DETACH DELETE d", id=document_id).consume()
    else:
        tx.run("MATCH (d:Document {document_id:$id}) SET d.updated_at=$now", id=document_id, now=utcnow()).consume()
    _bump(tx)
    return deleted


def _delete(engine, document_id, begin):
    require_versioning(engine.config)
    engine.setup()
    totals = dict(chunks=0, assertions=0, entities=0)
    with publication_lease(engine._driver, engine.config) as lease:
        versions, vids, snapshots = lease.write(begin)
        engine._discard_projections(snapshots)
        while True:
            # Each batch commits separately; an interrupted deletion is finished by deleting again.
            counts = lease.write(lambda tx: _sweep(tx, vids))
            for key in totals:
                totals[key] += counts[key]
            if not counts["occurrences"]:
                break
        deleted = lease.write(lambda tx: _finish(tx, document_id, vids))
    return DeletionReceipt(
        document_id=document_id, versions=versions, document_deleted=deleted, removed_snapshot_ids=snapshots,
        removed_chunks=totals["chunks"], removed_assertions=totals["assertions"], removed_entities=totals["entities"],
    )


def delete_document_version(engine, document_id, version):
    document_id, version = _identifier(document_id), _identifier(version)
    def begin(tx):
        _selection_lock(tx)
        row = tx.run(
            "MATCH (d:Document {document_id:$document})-[:HAS_VERSION]->(v:DocumentVersion {id:$vid}) "
            "RETURN d.current_version AS current", document=document_id, vid=version_identity(document_id, version),
        ).single()
        if row is None:
            raise VersionNotFound(f"Unknown document version: {document_id}/{version}")
        if row["current"] == version:
            raise VersionIsCurrent("This version is current; activate another version or deactivate the document before deleting it")
        return _retire(tx, document_id, [version])
    return _delete(engine, document_id, begin)


def delete_document(engine, document_id, *, expected_current):
    document_id = _identifier(document_id)
    if expected_current is not None:
        expected_current = _identifier(expected_current)
    def begin(tx):
        _selection_lock(tx)
        row = tx.run(
            "MATCH (d:Document {document_id:$document}) OPTIONAL MATCH (d)-[:HAS_VERSION]->(v:DocumentVersion) "
            "RETURN d.current_version AS current, collect(v.version) AS versions", document=document_id,
        ).single()
        if row is None:
            raise VersionNotFound(f"Unknown document: {document_id}")
        if row["current"] != expected_current:
            raise VersionConflict("Current version changed; refresh before deleting the document")
        tx.run("MATCH (d:Document {document_id:$document}) REMOVE d.current_version", document=document_id).consume()
        return _retire(tx, document_id, row["versions"])
    return _delete(engine, document_id, begin)

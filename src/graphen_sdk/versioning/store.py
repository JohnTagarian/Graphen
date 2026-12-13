"""Version manifest records. All mutation callbacks run inside fenced transactions."""
from datetime import datetime, timezone
from .errors import VersionConflict, VersionNotFound
from .identity import version_identity
from .models import DocumentVersionRecord


def utcnow() -> str:
    return datetime.now(timezone.utc).isoformat()


def require_versioning(config):
    if not config.versioning.enabled:
        from .errors import VersioningRequired
        raise VersioningRequired("Use a new versioned workspace; legacy data needs an explicit migration")


def get_version(driver, config, document_id, version) -> DocumentVersionRecord:
    with driver.session(database=config.database.name) as session:
        row = session.run("MATCH (v:DocumentVersion {id:$id}) RETURN v.record_json AS record", id=version_identity(document_id, version)).single()
    if row is None:
        raise VersionNotFound(f"Unknown document version: {document_id}/{version}")
    return DocumentVersionRecord.model_validate_json(row["record"])


def reserve_version(tx, record: DocumentVersionRecord) -> DocumentVersionRecord:
    vid = version_identity(record.document_id, record.version)
    row = tx.run("MATCH (v:DocumentVersion {id:$id}) RETURN v.record_json AS record", id=vid).single()
    if row is not None:
        existing = DocumentVersionRecord.model_validate_json(row["record"])
        if existing.manifest_id != record.manifest_id:
            raise VersionConflict("Document/version already has a different immutable manifest")
        return existing
    tx.run(
        "MERGE (d:Document {document_id:$document}) SET d.updated_at=$now "
        "CREATE (v:DocumentVersion {id:$id,document_id:$document,version:$version,manifest_id:$manifest,status:'ingesting',record_json:$record}) "
        "CREATE (d)-[:HAS_VERSION]->(v)", document=record.document_id, version=record.version, id=vid,
        manifest=record.manifest_id, record=record.model_dump_json(), now=utcnow(),
    ).consume()
    return record


def save_version(tx, record: DocumentVersionRecord) -> None:
    tx.run(
        "MATCH (v:DocumentVersion {id:$id}) SET v.status=$status,v.record_json=$record",
        id=version_identity(record.document_id, record.version), status=record.status, record=record.model_dump_json(),
    ).consume()


def attach_occurrence(tx, *, document_id, version, index, chunk_id, source_json, occurrence_id):
    tx.run(
        "MATCH (v:DocumentVersion {id:$vid}),(c:Chunk {chunk_id:$chunk}) "
        "MERGE (o:ChunkOccurrence {occurrence_id:$oid}) "
        "ON CREATE SET o.document_id=$document,o.version=$version,o.input_index=$index,o.source_json=$source "
        "MERGE (v)-[:HAS_OCCURRENCE]->(o) MERGE (o)-[:OF_ARTIFACT]->(c)",
        vid=version_identity(document_id, version), chunk=chunk_id, oid=occurrence_id,
        document=document_id, version=version, index=index, source=source_json,
    ).consume()

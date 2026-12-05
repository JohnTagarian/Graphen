"""Read-only versioned corpus catalogs, with validation before database setup."""
from pydantic import TypeAdapter

from ..questions.models import validate_page
from .errors import VersionNotFound
from .models import Identifier, DocumentSummary, DocumentVersionRecord, CorpusSnapshot
from .store import require_versioning, get_version


def _setup(engine, limit, offset):
    validate_page(limit, offset)
    require_versioning(engine.config)
    engine.setup()


def list_documents(engine, *, limit=50, offset=0):
    _setup(engine, limit, offset)
    with engine._driver.session(database=engine.config.database.name) as session:
        rows = session.run(
            "MATCH (d:Document) RETURN d.document_id AS document_id,d.current_version AS current_version "
            "ORDER BY d.document_id SKIP $offset LIMIT $limit", limit=limit, offset=offset,
        )
        return [DocumentSummary(**dict(row)) for row in rows]


def list_document_versions(engine, document_id, *, limit=50, offset=0):
    document_id = TypeAdapter(Identifier).validate_python(document_id)
    _setup(engine, limit, offset)
    def read(tx):
        exists = tx.run("MATCH (d:Document {document_id:$document}) RETURN count(d) AS count", document=document_id).single()
        if not exists["count"]:
            raise VersionNotFound(f"Unknown document: {document_id}")
        rows = tx.run(
            "MATCH (v:DocumentVersion {document_id:$document}) RETURN v.record_json AS record "
            "ORDER BY v.version SKIP $offset LIMIT $limit", document=document_id, limit=limit, offset=offset,
        )
        return [DocumentVersionRecord.model_validate_json(row["record"]) for row in rows]
    with engine._driver.session(database=engine.config.database.name) as session:
        return session.execute_read(read)


def get_document_version(engine, document_id, version):
    document_id = TypeAdapter(Identifier).validate_python(document_id)
    version = TypeAdapter(Identifier).validate_python(version)
    require_versioning(engine.config)
    engine.setup()
    return get_version(engine._driver, engine.config, document_id, version)


def list_snapshots(engine, *, limit=50, offset=0):
    _setup(engine, limit, offset)
    with engine._driver.session(database=engine.config.database.name) as session:
        rows = session.run(
            "MATCH (s:CorpusSnapshot) RETURN s.record_json AS record "
            "ORDER BY s.snapshot_id SKIP $offset LIMIT $limit", limit=limit, offset=offset,
        )
        return [CorpusSnapshot.model_validate_json(row["record"]) for row in rows]

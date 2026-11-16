import pytest
from graphen_sdk.versioning.errors import VersionConflict
from .support import PumpExtractor, TinyEmbedder, ingest


def test_ingest_ready_does_not_activate(neo4j_workspace):
    ws = neo4j_workspace
    assert ingest(ws).version_record.status == "ready"
    with ws.driver.session() as s:
        assert s.run("MATCH (d:Document) WHERE d.current_version IS NOT NULL RETURN count(d) AS n").single()["n"] == 0


def test_ready_manifest_is_immutable(neo4j_workspace):
    ws = neo4j_workspace
    original = ingest(ws)
    assert ingest(ws).skipped_count == 1
    with pytest.raises(VersionConflict):
        ingest(ws, text="P7 uses steel.")
    with ws.driver.session() as s:
        row = s.run("MATCH (v:DocumentVersion) RETURN v.manifest_id AS id,v.status AS status").single()
        assert (row["id"], row["status"]) == (original.version_record.manifest_id, "ready")


def test_retry_reuses_validated_extraction(neo4j_workspace):
    ws = neo4j_workspace
    extractor, embedder = PumpExtractor(), TinyEmbedder(fail_once=True)
    assert ingest(ws, extractor=extractor, embedder=embedder).version_record.status == "failed"
    result = ingest(ws, extractor=extractor, embedder=embedder)
    assert result.version_record.status == "ready"
    assert len(extractor.calls) == 1


def test_shared_text_preserves_occurrences(neo4j_workspace):
    ws = neo4j_workspace
    ingest(ws, document="pump")
    ingest(ws, document="copy")
    with ws.driver.session() as s:
        assert s.run("MATCH (c:Chunk) RETURN count(c) AS n").single()["n"] == 1
        assert s.run("MATCH (o:ChunkOccurrence) RETURN count(o) AS n").single()["n"] == 2


def test_pipeline_change_does_not_rewrite_old_artifact(neo4j_workspace):
    ws = neo4j_workspace
    ingest(ws)
    with ws.driver.session() as s:
        old = s.run("MATCH (c:Chunk) RETURN c.chunk_id AS id, c.text AS text").single()
        old = dict(old)
    ingest(ws, version="v2", extraction_identity="pump-v2")
    with ws.driver.session() as s:
        assert s.run("MATCH (c:Chunk) RETURN count(c) AS n").single()["n"] == 2
        assert s.run("MATCH (c:Chunk {chunk_id:$id}) RETURN c.text AS t", id=old["id"]).single()["t"] == old["text"]


def test_expired_writer_cannot_mark_ready(neo4j_workspace):
    from graphen_sdk.versioning.locks import publication_lease
    from graphen_sdk.versioning.errors import LeaseLost, WorkspaceBusy
    ws = neo4j_workspace
    with publication_lease(ws.driver, ws.config) as lease:
        with pytest.raises(WorkspaceBusy):
            with publication_lease(ws.driver, ws.config):
                pytest.fail("A second writer acquired an unexpired lease")
        with ws.driver.session() as session:
            session.run("MATCH (l:PublicationLease) SET l.expires_at=datetime()-duration({seconds:1})").consume()
        with pytest.raises(LeaseLost):
            lease.write(lambda tx: tx.run("CREATE (:ForbiddenWrite)").consume())
    with ws.driver.session() as session:
        assert session.run("MATCH (n:ForbiddenWrite) RETURN count(n) AS n").single()["n"] == 0


def test_partial_version_is_not_ready_and_retry_survives_restart(neo4j_workspace):
    from graphen_sdk import Engine
    ws = neo4j_workspace
    extractor = PumpExtractor()
    kwargs = dict(document_id="pump", version="v1", chunks=["P7 uses ceramic.", "P7 uses steel."], extractor=extractor, embedder=TinyEmbedder(fail_once=True), extraction_identity="pump-v1")
    assert ws.engine.ingest_document(**kwargs).version_record.status == "failed"
    with Engine(ws.config) as reopened:
        result = reopened.ingest_document(**kwargs)
    assert result.version_record.status == "ready"
    assert (result.input_count, result.failed_count) == (2, 0)
    assert len(extractor.calls) == 2

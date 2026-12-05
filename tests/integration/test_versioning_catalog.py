import pytest
from graphen_sdk import VersionNotFound
from graphen_sdk.versioning import ingestion
from .support import ingest, PumpExtractor, TinyEmbedder


def test_catalog_pagination_and_lexical_order(neo4j_workspace):
    ws = neo4j_workspace
    ingest(ws, document="z-doc", version="v2")
    ingest(ws, document="a-doc", version="v2")
    ingest(ws, document="a-doc", version="v1", text="P7 uses steel.")
    ws.engine.activate_document("a-doc", "v1", expected_current=None)
    snapshot = ws.engine.snapshot()
    docs = ws.engine.list_documents(limit=1)
    assert [(d.document_id, d.current_version) for d in docs] == [("a-doc", "v1")]
    assert ws.engine.list_documents(limit=1, offset=1)[0].document_id == "z-doc"
    assert [v.version for v in ws.engine.list_document_versions("a-doc")] == ["v1", "v2"]
    assert ws.engine.get_document_version("a-doc", "v2").status == "ready"
    assert snapshot.snapshot_id in [s.snapshot_id for s in ws.engine.list_snapshots()]
    assert ws.engine.snapshot().versions == {"a-doc": "v1"}
    with pytest.raises(VersionNotFound):
        ws.engine.list_document_versions("unknown")


def test_manifest_helper_matches_default_ingestion_reservation(neo4j_workspace, monkeypatch):
    ws = neo4j_workspace
    monkeypatch.setattr(ingestion, "build_extractor", lambda _: PumpExtractor())
    monkeypatch.setattr(ingestion, "SentenceTransformerEmbedder", lambda _: TinyEmbedder())
    payload = dict(document_id="pump", version="v1", chunks=["P7 uses ceramic."], source={"uri": "sample.txt"})
    expected = ws.engine.document_manifest_id(**payload)
    report = ws.engine.ingest_document(**payload)
    assert report.version_record.status == "ready"
    assert report.version_record.manifest_id == expected
    assert ws.engine.get_document_version("pump", "v1").manifest_id == expected

from concurrent.futures import ThreadPoolExecutor
import pytest
from graphen_sdk.versioning.errors import VersionConflict, VersionNotReady, VersionNotFound, SnapshotNotFound
from .support import ingest, TinyEmbedder


def test_activation_receipt_captures_both_full_views(neo4j_workspace):
    from graphen_sdk.versioning.views import load_snapshot
    ws = neo4j_workspace
    ingest(ws)
    ingest(ws, document="other")
    ws.engine.activate_document("pump", "v1", expected_current=None)
    ws.engine.activate_document("other", "v1", expected_current=None)
    ingest(ws, version="v2", text="P7 uses steel.")
    receipt = ws.engine.activate_document("pump", "v2", expected_current="v1")
    before = load_snapshot(ws.driver, ws.config, receipt.before_snapshot_id)
    after = load_snapshot(ws.driver, ws.config, receipt.after_snapshot_id)
    assert before.versions == {"pump": "v1", "other": "v1"}
    assert after.versions == {"pump": "v2", "other": "v1"}
    assert before.snapshot_id != after.snapshot_id


def test_activation_compare_and_swap(neo4j_workspace):
    ws = neo4j_workspace
    ingest(ws)
    ingest(ws, version="v2", text="P7 uses steel.")
    ingest(ws, version="v3")
    ws.engine.activate_document("pump", "v1", expected_current=None)
    def activate(version):
        try:
            ws.engine.activate_document("pump", version, expected_current="v1")
            return "won"
        except VersionConflict:
            return "lost"
    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(activate, ["v2", "v3"])) == ["lost", "won"]


def test_explicit_override_pins_other_documents(neo4j_workspace):
    from graphen_sdk.versioning.views import resolve_view
    ws = neo4j_workspace
    ingest(ws)
    ingest(ws, version="v2", text="P7 uses steel.")
    ingest(ws, document="other")
    ws.engine.activate_document("pump", "v2", expected_current=None)
    ws.engine.activate_document("other", "v1", expected_current=None)
    view = resolve_view(ws.driver, ws.config, versions={"pump": "v1"})
    ingest(ws, version="v2", document="other", text="P7 uses steel.")
    ws.engine.activate_document("other", "v2", expected_current="v1")
    assert view.snapshot.versions == {"pump": "v1", "other": "v1"}
    loaded = resolve_view(ws.driver, ws.config, snapshot_id=view.snapshot.snapshot_id)
    assert loaded.snapshot == view.snapshot


def test_unknown_or_unready_version_never_falls_back(neo4j_workspace):
    from graphen_sdk.versioning.views import resolve_view
    ws = neo4j_workspace
    ingest(ws)
    ws.engine.activate_document("pump", "v1", expected_current=None)
    failed = ingest(ws, version="failed", text="P7 uses steel.", embedder=TinyEmbedder(fail_once=True))
    assert failed.version_record.status == "failed"
    with pytest.raises(VersionNotReady):
        ws.engine.activate_document("pump", "failed", expected_current="v1")
    with pytest.raises(VersionNotFound):
        resolve_view(ws.driver, ws.config, versions={"pump": "absent"})
    with pytest.raises(SnapshotNotFound):
        resolve_view(ws.driver, ws.config, snapshot_id="absent")
    assert ws.engine.snapshot().versions == {"pump": "v1"}


def test_empty_snapshot_is_valid(neo4j_workspace):
    ws = neo4j_workspace
    first = ws.engine.snapshot()
    ingest(ws)
    assert first.versions == {}
    assert ws.engine.snapshot().snapshot_id == first.snapshot_id

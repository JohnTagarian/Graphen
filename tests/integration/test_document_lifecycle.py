"""Editable metadata, deactivation and deletion in a disposable versioned workspace."""
from concurrent.futures import ThreadPoolExecutor
from types import SimpleNamespace
import pytest

from graphen_sdk import Engine, VersionConflict, VersionIsCurrent, VersionNotFound, SnapshotNotFound, WorkspaceBusy
from graphen_sdk.versioning.views import resolve_view
from .support import TinyEmbedder, ingest, ingest_chunks, graph_counts


def test_validation_precedes_connection():
    engine = Engine(None)
    for kwargs in ({"title": "x" * 201}, {"description": "x" * 2001}, {"tags": ["x" * 41]},
                   {"tags": [str(i) for i in range(21)]}, {"tags": "ops"}, {"title": 3}):
        with pytest.raises(ValueError):
            engine.update_document("pump", **kwargs)
    for call in (lambda: engine.update_document(" ", title="x"), lambda: engine.delete_document_version("pump", " "),
                 lambda: engine.delete_document(" ", expected_current=None),
                 lambda: engine.deactivate_document(" ", expected_current="v1")):
        with pytest.raises(ValueError):
            call()
    with pytest.raises(ValueError):
        engine.list_documents(q="x" * 201)


def test_metadata_round_trip_and_search(neo4j_workspace):
    engine = neo4j_workspace.engine
    ingest(neo4j_workspace)
    ingest(neo4j_workspace, document="other")
    other, pump = engine.list_documents()
    assert (pump.document_id, pump.title, pump.description, pump.tags, pump.version_count) == ("pump", None, None, [], 1)
    assert pump.updated_at is not None
    updated = engine.update_document("pump", title="  Pump Manual ", tags=["ops", " ops", "Café", ""])
    assert (updated.title, updated.tags, updated.description) == ("Pump Manual", ["ops", "Café"], None)
    assert updated.updated_at >= pump.updated_at
    updated = engine.update_document("pump", description="Field service guide")
    assert (updated.title, updated.description, updated.tags) == ("Pump Manual", "Field service guide", ["ops", "Café"])
    assert [d.document_id for d in engine.list_documents(q="manual")] == ["pump"]
    assert [d.document_id for d in engine.list_documents(q="OTH")] == ["other"]
    assert [d.document_id for d in engine.list_documents(q="")] == ["other", "pump"]
    assert engine.list_documents(q="absent") == []
    assert engine.list_documents(q="pump", limit=1, offset=1) == []
    cleared = engine.update_document("pump", title="", description=None, tags=[])
    assert (cleared.title, cleared.description, cleared.tags) == (None, None, [])
    assert engine.list_documents(q="manual") == []
    with pytest.raises(VersionNotFound):
        engine.update_document("absent", title="x")


def test_deactivate_compare_and_swap(neo4j_workspace):
    from graphen_sdk.versioning.views import load_snapshot
    ws = neo4j_workspace
    engine = ws.engine
    ingest(ws)
    ingest(ws, document="other")
    engine.activate_document("pump", "v1", expected_current=None)
    engine.activate_document("other", "v1", expected_current=None)
    for expected in ("v2", None):
        with pytest.raises(VersionConflict):
            engine.deactivate_document("pump", expected_current=expected)
    with pytest.raises(VersionNotFound):
        engine.deactivate_document("absent", expected_current="v1")
    receipt = engine.deactivate_document("pump", expected_current="v1")
    assert receipt.previous_version == "v1"
    assert load_snapshot(ws.driver, ws.config, receipt.before_snapshot_id).versions == {"pump": "v1", "other": "v1"}
    assert load_snapshot(ws.driver, ws.config, receipt.after_snapshot_id).versions == {"other": "v1"}
    assert engine.snapshot().snapshot_id == receipt.after_snapshot_id
    pump = engine.list_documents(q="pump")[0]
    assert pump.current_version is None and pump.version_count == 1
    with pytest.raises(VersionConflict):
        engine.deactivate_document("pump", expected_current=None)

    def deactivate(_):
        try:
            engine.deactivate_document("other", expected_current="v1")
            return "won"
        except (VersionConflict, WorkspaceBusy):
            return "lost"
    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(deactivate, range(2))) == ["lost", "won"]
    assert engine.snapshot().versions == {}


def test_delete_version_keeps_shared_artifacts(neo4j_workspace):
    ws = neo4j_workspace
    engine = ws.engine
    ingest_chunks(ws, "pump", "v1", ["P7/Pump USES ceramic/Material", "P7/Pump LOCATED_IN plant/Site", "gasket/Part PART_OF P7/Pump"])
    ingest_chunks(ws, "pump", "v2", ["P7/Pump USES steel/Material", "P7/Pump LOCATED_IN plant/Site"])
    ingest_chunks(ws, "copy", "v1", ["P7/Pump USES ceramic/Material"])
    first = engine.activate_document("pump", "v1", expected_current=None)
    second = engine.activate_document("copy", "v1", expected_current=None)
    third = engine.activate_document("pump", "v2", expected_current="v1")
    kept = engine.graph_statistics(snapshot_id=third.after_snapshot_id)
    before = graph_counts(ws)
    assert (before["chunks"], before["entities"], before["assertions"]) == (4, 5, 4)
    with pytest.raises(VersionIsCurrent):
        engine.delete_document_version("pump", "v2")
    with pytest.raises(VersionNotFound):
        engine.delete_document_version("pump", "absent")
    assert graph_counts(ws) == before

    receipt = engine.delete_document_version("pump", "v1")
    assert receipt.versions == ["v1"] and not receipt.document_deleted
    assert receipt.removed_snapshot_ids == sorted({first.after_snapshot_id, second.after_snapshot_id})
    assert (receipt.removed_chunks, receipt.removed_assertions, receipt.removed_entities) == (1, 1, 1)
    after = graph_counts(ws)
    assert after == {**before, "chunks": 3, "entities": 4, "assertions": 3, "checkpoints": 3,
                     "occurrences": before["occurrences"] - 3, "versions": 2,
                     "snapshots": before["snapshots"] - 2}
    assert [v.version for v in engine.list_document_versions("pump")] == ["v2"]
    with pytest.raises(VersionNotFound):
        engine.get_document_version("pump", "v1")
    for removed in receipt.removed_snapshot_ids:
        with pytest.raises(SnapshotNotFound):
            engine.graph_statistics(snapshot_id=removed)
        with pytest.raises(SnapshotNotFound):
            engine.query("ceramic", snapshot_id=removed)
    assert engine.graph_statistics(snapshot_id=third.after_snapshot_id) == kept
    assert engine.graph_statistics(snapshot_id=first.before_snapshot_id)["documents"] == 0
    assert {s.snapshot_id for s in engine.list_snapshots()}.isdisjoint(receipt.removed_snapshot_ids)
    assert engine.explore_graph(name="gasket", kind="Part")["focus"] is None
    assert engine.list_documents(q="pump")[0].version_count == 1


def test_delete_document_cascades_and_drops_projections(neo4j_workspace):
    ws = neo4j_workspace
    engine = ws.engine
    engine._query_encoder = SimpleNamespace(encode=lambda text: TinyEmbedder().embed([text])[0])
    ingest_chunks(ws, "pump", "v1", ["P7/Pump USES ceramic/Material"])
    ingest_chunks(ws, "pump", "v2", ["P7/Pump USES steel/Material", "P8/Pump USES brass/Material"])
    ingest_chunks(ws, "copy", "v1", ["P8/Pump USES brass/Material", "copy/Note"])
    engine.activate_document("pump", "v2", expected_current=None)
    engine.activate_document("copy", "v1", expected_current=None)
    saved = engine.snapshot().snapshot_id
    assert engine.query("steel", tool="graph", snapshot_id=saved).snapshot_id == saved
    cache = engine._scoped_projections
    [(key, entry)] = cache._entries.items()
    assert key[0] == saved
    with pytest.raises(VersionConflict):
        engine.delete_document("pump", expected_current="v1")
    assert engine.snapshot().versions == {"pump": "v2", "copy": "v1"}

    revision = engine.query("steel", output="chunks").corpus_revision
    receipt = engine.delete_document("pump", expected_current="v2")
    assert receipt.versions == ["v1", "v2"] and receipt.document_deleted
    assert saved in receipt.removed_snapshot_ids
    assert (receipt.removed_chunks, receipt.removed_assertions, receipt.removed_entities) == (2, 2, 3)
    assert cache._entries == {}
    with ws.driver.session(database=ws.config.database.name) as session:
        assert not session.run("CALL gds.graph.exists($name) YIELD exists RETURN exists",
                               name=entry["projection"]["name"]).single()["exists"]
    assert [d.document_id for d in engine.list_documents()] == ["copy"]
    counts = graph_counts(ws)
    assert (counts["chunks"], counts["entities"], counts["assertions"], counts["checkpoints"]) == (2, 3, 1, 2)
    current = engine.query("steel", output="chunks")
    assert current.corpus_revision > revision
    assert {c.text for c in current.chunks} <= {"P8/Pump USES brass/Material", "copy/Note"}
    assert all(s.document_id == "copy" for c in current.chunks for s in c.sources)
    assert engine.graph_statistics()["documents"] == 1
    assert engine.explore_graph(name="P7", kind="Pump")["focus"] is None
    with pytest.raises(SnapshotNotFound):
        engine.query("steel", snapshot_id=saved)
    with pytest.raises(VersionNotFound):
        engine.delete_document("pump", expected_current=None)

    with pytest.raises(VersionConflict):
        engine.delete_document("copy", expected_current=None)
    engine.deactivate_document("copy", expected_current="v1")
    assert engine.delete_document("copy", expected_current=None).document_deleted
    # Only the empty selection remains: deleting copy removed every snapshot that selected it.
    assert graph_counts(ws) == dict(chunks=0, entities=0, assertions=0, checkpoints=0, occurrences=0,
                                    versions=0, documents=0, snapshots=1)
    assert engine.graph_overview()["top_entities"] == []


def test_failed_version_and_large_versions_delete_in_batches(neo4j_workspace, monkeypatch):
    from graphen_sdk.versioning import lifecycle
    ws = neo4j_workspace
    engine = ws.engine
    monkeypatch.setattr(lifecycle, "_BATCH", 2)
    ingest_chunks(ws, "pump", "v1", [f"P{i}/Pump USES steel/Material" for i in range(5)])
    failed = ingest(ws, version="bad", text="P7 uses ceramic.", embedder=TinyEmbedder(fail_once=True))
    assert failed.version_record.status == "failed"
    receipt = engine.delete_document_version("pump", "v1")
    assert (receipt.removed_chunks, receipt.removed_assertions, receipt.removed_entities) == (5, 5, 6)
    receipt = engine.delete_document_version("pump", "bad")
    assert receipt.document_deleted and receipt.removed_chunks == 0
    # The failed item's validated checkpoint is extracted data of the deleted version too.
    assert graph_counts(ws) == dict(chunks=0, entities=0, assertions=0, checkpoints=0, occurrences=0,
                                    versions=0, documents=0, snapshots=0)


def test_recreated_snapshot_never_reuses_projection(neo4j_workspace):
    from graphen_sdk.retrieval.scoped import scoped_graph_retrieve
    from graphen_sdk.retrieval.scoped_projection import ScopedProjectionCache
    ws = neo4j_workspace
    ingest(ws)
    view = resolve_view(ws.driver, ws.config, versions={"pump": "v1"})
    cache = ScopedProjectionCache()  # another Engine's cache: never told about the deletion
    kwargs = dict(query="material", top_k=5, encode=lambda _: [1.0, 0.0], projections=cache)
    with ws.driver.session() as session:
        try:
            before, trace = scoped_graph_retrieve(session, ws.config, view=view, **kwargs)
            assert ws.engine.delete_document_version("pump", "v1").removed_snapshot_ids == [view.snapshot.snapshot_id]
            ingest(ws)
            again = resolve_view(ws.driver, ws.config, versions={"pump": "v1"})
            assert again.snapshot == view.snapshot
            after, retrace = scoped_graph_retrieve(session, ws.config, view=again, **kwargs)
            assert retrace["projection"]["name"] != trace["projection"]["name"]
            assert [r["text"] for r in after] == [r["text"] for r in before] == ["P7 uses ceramic."]
        finally:
            cache.close(session)

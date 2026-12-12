"""Explorer reads use only ready, selected sources in a disposable workspace."""
import pytest

from graphen_sdk import Engine
from graphen_sdk.ingestion.models import ExtractionDocument
from graphen_sdk.versioning.errors import SnapshotNotFound, VersionNotFound, VersionNotReady
from .support import PumpExtractor, TinyEmbedder, ingest


def test_validation_precedes_connection():
    engine = Engine(None)
    for page in ({"limit": 0}, {"limit": 101}, {"limit": True}, {"offset": -1}):
        with pytest.raises(ValueError):
            engine.explore_graph(**page)
        with pytest.raises(ValueError):
            engine.inspect_document("pump", "v1", **page)
    with pytest.raises(ValueError):
        engine.explore_graph(name="P7")
    with pytest.raises(ValueError):
        engine.graph_statistics(snapshot_id=" ")


def test_selection_counts_and_scoped_sources(neo4j_workspace):
    ws = neo4j_workspace
    engine = ws.engine
    ingest(ws)
    assert engine.graph_statistics() == dict(documents=0, chunks=0, occurrences=0, entities=0,
                                             assertions=0, entity_types=[], relations=[])
    assert engine.explore_graph() == dict(items=[], total=0, focus=None, edges=[], edge_total=0)
    assert engine.list_snapshots() == []
    engine.activate_document("pump", "v1", expected_current=None)
    ingest(ws, document="copy")
    saved = engine.activate_document("copy", "v1", expected_current=None).after_snapshot_id
    # Identical endpoints on an unselected assertion must not leak into either view.
    ingest(ws, version="hidden", text="P7 also uses ceramic.")
    ingest(ws, version="v2", text="P7 uses steel.")
    engine.activate_document("pump", "v2", expected_current="v1")
    assert engine.graph_statistics(snapshot_id=saved) == dict(
        documents=2, chunks=1, occurrences=2, entities=2, assertions=1,
        entity_types=[dict(name="Material", count=1), dict(name="Pump", count=1)],
        relations=[dict(name="USES_MATERIAL", count=1)],
    )
    assert engine.graph_statistics()["assertions"] == 2
    page = engine.explore_graph(snapshot_id=saved, q="RAM", entity_type="Material")
    assert page["items"] == [page["focus"]] == [dict(name="ceramic", type="Material")]
    assert page["total"] == 1 and page["edge_total"] == 2
    assert page["edges"] == [
        dict(head="P7", head_type="Pump", relation="USES_MATERIAL", tail="ceramic",
             tail_type="Material", evidence_quote="P7 uses ceramic.",
             document_id=doc, version="v1", input_index=0)
        for doc in ("copy", "pump")
    ]
    assert engine.explore_graph(snapshot_id=saved, name="steel", kind="Material")["focus"] is None
    page = engine.explore_graph(name="P7", kind="Pump", q="steel", relation="USES_MATERIAL")
    assert page["focus"] == dict(name="P7", type="Pump")
    assert {e["tail"] for e in page["edges"]} == {"ceramic", "steel"}
    assert engine.explore_graph(relation="OTHER")["edge_total"] == 0
    assert engine.explore_graph(limit=1, offset=1)["items"] == engine.explore_graph()["items"][1:2]
    assert engine.explore_graph(offset=10)["total"] == 3


def test_inspect_historical_occurrences_and_edge_bound(neo4j_workspace):
    engine = neo4j_workspace.engine
    text = "P7 uses ceramic."
    engine.ingest_document(document_id="pump", version="v1", chunks=[text] * 41,
                           extractor=PumpExtractor(), embedder=TinyEmbedder(), extraction_identity="pump-v1")
    engine.activate_document("pump", "v1", expected_current=None)
    result = engine.explore_graph(name="P7", kind="Pump")
    assert result["edge_total"] == 41
    assert [e["input_index"] for e in result["edges"]] == list(range(40))
    ingest(neo4j_workspace, version="v2", text="P7 uses steel.")
    engine.activate_document("pump", "v2", expected_current="v1")
    page = engine.inspect_document("pump", "v1", offset=39, limit=2)
    assert page["total"] == 41
    first, second = page["items"]
    assert first["input_index"] == 39 and second == {**first, "input_index": 40}
    assert first["text"] == text and len(first["entities"]) == 2
    assert first["assertions"][0]["evidence_quote"] == text
    assert "embedding" not in str(page)
    assert engine.inspect_document("pump", "v1", offset=41)["items"] == []


def test_isolated_entity_and_missing_records(neo4j_workspace):
    class Solo:
        def extract(self, text):
            return ExtractionDocument.model_validate({"entities": [
                dict(id="pump", name="P7", type="Pump", evidence_quote="P7"),
            ]})

    ws = neo4j_workspace
    ingest(ws, extractor=Solo(), text="P7")
    ws.engine.activate_document("pump", "v1", expected_current=None)
    assert ws.engine.explore_graph() == dict(items=[dict(name="P7", type="Pump")], total=1,
                                              focus=dict(name="P7", type="Pump"), edges=[], edge_total=0)
    for read in (ws.engine.graph_statistics, ws.engine.explore_graph):
        with pytest.raises(SnapshotNotFound):
            read(snapshot_id="missing")
    with pytest.raises(VersionNotFound):
        ws.engine.inspect_document("pump", "missing")
    ingest(ws, version="bad", text="P7 uses steel.", embedder=TinyEmbedder(fail_once=True))
    with pytest.raises(VersionNotReady):
        ws.engine.inspect_document("pump", "bad")

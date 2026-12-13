"""Overview and node-link reads count only assertions whose source chunk is selected."""
import pytest

from graphen_sdk import Engine
from graphen_sdk.versioning.errors import SnapshotNotFound
from graphen_sdk.versioning.identity import identity
from .support import ingest_chunks

CERAMIC = "P7/Pump USES ceramic/Material"


def node(name, kind, degree, mentions, documents):
    return dict(id=identity("entity", [name, kind]), name=name, type=kind, degree=degree, mentions=mentions, documents=documents)


def edge(head, relation, tail, count, evidence):
    source, target = identity("entity", list(head)), identity("entity", list(tail))
    return dict(id=identity("edge", [source, relation, target]), source=source, target=target,
                relation=relation, count=count, evidence=evidence)


@pytest.fixture
def corpus(neo4j_workspace):
    ws = neo4j_workspace
    ingest_chunks(ws, "alpha", "v1", [CERAMIC, "P7/Pump LOCATED_IN plant/Site", "P8/Pump USES ceramic/Material"])
    ingest_chunks(ws, "beta", "v1", [CERAMIC, "lonely/Note"])
    # Same endpoints in an unselected chunk must never count in the selected views.
    ingest_chunks(ws, "alpha", "v2", [CERAMIC + " again", "P7/Pump USES steel/Material"])
    ws.engine.activate_document("alpha", "v1", expected_current=None)
    ws.engine.activate_document("beta", "v1", expected_current=None)
    ws.engine.update_document("alpha", title="Alpha manual")
    return ws.engine, ws.engine.snapshot().snapshot_id


def test_validation_precedes_connection():
    engine = Engine(None)
    for limit in (0, 101, True, "5"):
        with pytest.raises(ValueError):
            engine.graph_overview(limit=limit)
    for kwargs in ({"limit": 0}, {"limit": 151}, {"limit": 2.0}, {"name": "P7"}, {"kind": "Pump"}, {"relation": None}):
        with pytest.raises(ValueError):
            engine.graph_subgraph(**kwargs)
    with pytest.raises(ValueError):
        engine.graph_overview(snapshot_id=" ")


def test_overview_ranks_selected_degree_bridges_and_contribution(corpus):
    engine, saved = corpus
    overview = engine.graph_overview()
    assert overview == engine.graph_overview(snapshot_id=saved)
    assert overview["top_entities"] == [
        node("P7", "Pump", 2, 2, 2), node("ceramic", "Material", 2, 2, 2), node("P8", "Pump", 1, 1, 1),
        node("plant", "Site", 1, 1, 1), node("lonely", "Note", 0, 1, 1),
    ]
    assert overview["bridges"] == [
        dict(id=identity("entity", [name, kind]), name=name, type=kind, documents=["alpha", "beta"], degree=2)
        for name, kind in (("P7", "Pump"), ("ceramic", "Material"))
    ]
    assert overview["documents"] == [
        dict(document_id="alpha", version="v1", title="Alpha manual", chunks=3, entities=4, assertions=3),
        dict(document_id="beta", version="v1", title=None, chunks=2, entities=3, assertions=1),
    ]
    assert overview["isolated_entities"] == 1
    assert overview["entity_types"] == [dict(name="Pump", count=2), dict(name="Material", count=1),
                                        dict(name="Note", count=1), dict(name="Site", count=1)]
    assert overview["relations"] == [dict(name="USES", count=2), dict(name="LOCATED_IN", count=1)]
    limited = engine.graph_overview(limit=1)
    assert [e["name"] for e in limited["top_entities"]] == [e["name"] for e in limited["bridges"]] == ["P7"]
    assert limited["documents"] == overview["documents"]


def test_overview_and_subgraph_follow_snapshot_pinning(corpus):
    engine, saved = corpus
    pinned = engine.graph_overview(snapshot_id=saved)
    pinned_graph = engine.graph_subgraph(snapshot_id=saved)
    engine.activate_document("alpha", "v2", expected_current="v1")
    assert engine.graph_overview(snapshot_id=saved) == pinned
    assert engine.graph_subgraph(snapshot_id=saved) == pinned_graph
    current = engine.graph_overview()
    assert current["top_entities"][0] == node("P7", "Pump", 3, 3, 2)
    assert current["relations"] == [dict(name="USES", count=3)]
    focus = engine.graph_subgraph(name="P7", kind="Pump")
    assert focus["edges"] == [
        edge(("P7", "Pump"), "USES", ("ceramic", "Material"), 2, [CERAMIC, CERAMIC + " again"]),
        edge(("P7", "Pump"), "USES", ("steel", "Material"), 1, ["P7/Pump USES steel/Material"]),
    ]
    engine.deactivate_document("beta", expected_current="v1")
    assert [d["document_id"] for d in engine.graph_overview()["documents"]] == ["alpha"]
    for read in (engine.graph_overview, engine.graph_subgraph):
        with pytest.raises(SnapshotNotFound):
            read(snapshot_id="missing")


def test_subgraph_induced_top_entities_filters_and_truncation(corpus):
    engine, saved = corpus
    graph = engine.graph_subgraph(snapshot_id=saved)
    assert graph["nodes"] == engine.graph_overview(snapshot_id=saved)["top_entities"]
    assert graph["truncated"] is False
    assert graph["edges"] == [
        edge(("P7", "Pump"), "LOCATED_IN", ("plant", "Site"), 1, ["P7/Pump LOCATED_IN plant/Site"]),
        edge(("P7", "Pump"), "USES", ("ceramic", "Material"), 1, [CERAMIC]),
        edge(("P8", "Pump"), "USES", ("ceramic", "Material"), 1, ["P8/Pump USES ceramic/Material"]),
    ]
    top = engine.graph_subgraph(limit=2)
    assert [n["name"] for n in top["nodes"]] == ["P7", "ceramic"] and top["truncated"] is True
    assert [e["relation"] for e in top["edges"]] == ["USES"] and top["edges"][0]["count"] == 1
    pumps = engine.graph_subgraph(entity_type="Pump")
    assert [n["name"] for n in pumps["nodes"]] == ["P7", "P8"] and pumps["edges"] == []
    located = engine.graph_subgraph(relation="LOCATED_IN")
    assert [n["name"] for n in located["nodes"]] == ["P7", "plant"]
    assert [e["relation"] for e in located["edges"]] == ["LOCATED_IN"]
    assert engine.graph_subgraph(relation="ABSENT") == dict(nodes=[], edges=[], truncated=False)


def test_subgraph_focus_expansion(corpus):
    engine, saved = corpus
    focus = engine.graph_subgraph(name="ceramic", kind="Material")
    assert [n["name"] for n in focus["nodes"]] == ["ceramic", "P7", "P8"] and focus["truncated"] is False
    assert [(e["source"], e["target"]) for e in focus["edges"]] == [
        (identity("entity", ["P7", "Pump"]), identity("entity", ["ceramic", "Material"])),
        (identity("entity", ["P8", "Pump"]), identity("entity", ["ceramic", "Material"])),
    ]
    first = engine.graph_subgraph(name="ceramic", kind="Material", limit=2)
    assert [n["name"] for n in first["nodes"]] == ["ceramic", "P7"] and first["truncated"] is True
    alone = engine.graph_subgraph(name="ceramic", kind="Material", limit=1)
    assert [n["name"] for n in alone["nodes"]] == ["ceramic"] and alone["edges"] == [] and alone["truncated"]
    # Expanding P7 also returns P7 -> plant and every edge among the returned nodes.
    expanded = engine.graph_subgraph(name="P7", kind="Pump")
    assert [n["name"] for n in expanded["nodes"]] == ["P7", "ceramic", "plant"]
    assert [e["relation"] for e in expanded["edges"]] == ["LOCATED_IN", "USES"]
    assert [n["name"] for n in engine.graph_subgraph(name="P7", kind="Pump", relation="USES")["nodes"]] == ["P7", "ceramic"]
    assert [n["name"] for n in engine.graph_subgraph(name="P7", kind="Pump", entity_type="Site")["nodes"]] == ["P7", "plant"]
    assert engine.graph_subgraph(name="lonely", kind="Note")["nodes"] == [node("lonely", "Note", 0, 1, 1)]
    for name, kind in (("steel", "Material"), ("P7", "Site")):
        assert engine.graph_subgraph(name=name, kind=kind) == dict(nodes=[], edges=[], truncated=False)


def test_edge_evidence_is_bounded_and_empty_selection(neo4j_workspace):
    engine = neo4j_workspace.engine
    assert engine.graph_overview() == dict(top_entities=[], bridges=[], documents=[], isolated_entities=0,
                                           entity_types=[], relations=[])
    assert engine.graph_subgraph() == dict(nodes=[], edges=[], truncated=False)
    quotes = [f"P9/Pump FEEDS tank/Tank {word}" for word in ("one", "two", "three", "four")]
    ingest_chunks(neo4j_workspace, "feed", "v1", quotes)
    engine.activate_document("feed", "v1", expected_current=None)
    [feeds] = engine.graph_subgraph()["edges"]
    assert feeds["count"] == 4 and feeds["evidence"] == sorted(quotes)[:3]

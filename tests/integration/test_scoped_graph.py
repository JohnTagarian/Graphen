import pytest
from graphen_sdk.config import GraphRetrievalConfig
from graphen_sdk.versioning.views import resolve_view
from .support import ingest


def scoped(ws, view, *, tool="graph", encode=lambda _: [1.0, 0.0]):
    from graphen_sdk.retrieval.scoped import scoped_graph_retrieve, scoped_vector_retrieve
    from graphen_sdk.retrieval.scoped_projection import ScopedProjectionCache
    with ws.driver.session() as s:
        if tool == "vector":
            return scoped_vector_retrieve(s, ws.config, view=view, query="material", top_k=10, encode=encode)
        cache = ScopedProjectionCache()
        try:
            return scoped_graph_retrieve(s, ws.config, view=view, query="material", top_k=10, encode=encode, projections=cache)
        finally:
            cache.close(s)


def test_out_of_scope_nearest_nodes_cannot_starve_top_k(neo4j_workspace):
    ws = neo4j_workspace
    ingest(ws)
    ws.engine.activate_document("pump", "v1", expected_current=None)
    view = resolve_view(ws.driver, ws.config)
    ingest(ws, version="v2", text="P7 uses steel.")
    rows, trace = scoped(ws, view, tool="vector", encode=lambda _: [0.0, 1.0])
    assert len(rows) == 1
    assert rows[0]["text"] == "P7 uses ceramic."
    assert rows[0]["sources"][0]["version"] == "v1"


def test_unactivated_version_cannot_change_old_seeds_ranks_or_hints(neo4j_workspace):
    from graphen_sdk.retrieval.scoped import scoped_relation_hints
    ws = neo4j_workspace
    ingest(ws)
    ws.engine.activate_document("pump", "v1", expected_current=None)
    view = resolve_view(ws.driver, ws.config)
    before, bt = scoped(ws, view)
    with ws.driver.session() as s:
        hints = scoped_relation_hints(s, ws.config, view)
    ingest(ws, version="v2", text="P7 uses steel.")
    after, at = scoped(ws, view)
    assert [r["chunk_id"] for r in after] == [r["chunk_id"] for r in before]
    assert [r["score"] for r in after] == pytest.approx([r["score"] for r in before])
    assert bt["seed"] == at["seed"]
    with ws.driver.session() as s:
        assert scoped_relation_hints(s, ws.config, view) == hints
    assert [source["version"] for row in after for source in row["sources"]] == ["v1"]


@pytest.mark.parametrize("mode", ["triple", "entity", "chunk"])
def test_all_seed_modes_respect_view(neo4j_workspace, mode):
    ws = neo4j_workspace
    ingest(ws)
    ingest(ws, version="v2", text="P7 uses steel.")
    graph = ws.config.retrieval.graph.model_copy(update={"seed_mode": mode})
    ws.config = ws.config.model_copy(update={"retrieval": ws.config.retrieval.model_copy(update={"graph": graph})})
    rows, _ = scoped(ws, resolve_view(ws.driver, ws.config, versions={"pump": "v1"}))
    assert len(rows) == 1
    assert rows[0]["text"] == "P7 uses ceramic."


def test_duplicate_content_returns_all_valid_sources_once(neo4j_workspace):
    ws = neo4j_workspace
    ingest(ws, document="pump")
    ingest(ws, document="copy")
    view = resolve_view(ws.driver, ws.config, versions={"pump": "v1", "copy": "v1"})
    rows, _ = scoped(ws, view)
    assert len(rows) == 1
    assert {source["document_id"] for source in rows[0]["sources"]} == {"pump", "copy"}


def test_no_seeds_or_empty_view_returns_diagnostics(neo4j_workspace):
    ws = neo4j_workspace
    rows, trace = scoped(ws, resolve_view(ws.driver, ws.config))
    assert rows == []
    assert trace["abort_reason"] == "no_seeds"


def test_isolated_chunk_seed_can_be_retrieved(neo4j_workspace):
    from graphen_sdk.ingestion.models import ExtractionDocument
    from .support import TinyEmbedder
    class EmptyExtractor:
        def extract(self, text):
            return ExtractionDocument()
    ws = neo4j_workspace
    ws.engine.ingest_document(document_id="note", version="v1", chunks=["A plain note."], extractor=EmptyExtractor(), embedder=TinyEmbedder(), extraction_identity="empty-v1")
    graph = ws.config.retrieval.graph.model_copy(update={"seed_mode": "chunk"})
    ws.config = ws.config.model_copy(update={"retrieval": ws.config.retrieval.model_copy(update={"graph": graph})})
    rows, _ = scoped(ws, resolve_view(ws.driver, ws.config, versions={"note": "v1"}))
    assert [r["text"] for r in rows] == ["A plain note."]


def test_cached_projection_rebuilds_after_catalog_loss(neo4j_workspace):
    from graphen_sdk.retrieval.scoped import scoped_graph_retrieve
    from graphen_sdk.retrieval.scoped_projection import ScopedProjectionCache
    ws = neo4j_workspace
    ingest(ws)
    view = resolve_view(ws.driver, ws.config, versions={"pump": "v1"})
    cache = ScopedProjectionCache()
    with ws.driver.session() as s:
        kwargs = dict(view=view, query="material", top_k=5, encode=lambda _: [1.0, 0.0], projections=cache)
        before, trace = scoped_graph_retrieve(s, ws.config, **kwargs)
        s.run("CALL gds.graph.drop($name,false) YIELD graphName RETURN graphName", name=trace["projection"]["name"]).consume()
        after, _ = scoped_graph_retrieve(s, ws.config, **kwargs)
        assert [r["chunk_id"] for r in after] == [r["chunk_id"] for r in before]
        cache.close(s)

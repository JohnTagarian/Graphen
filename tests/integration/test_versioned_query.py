from types import SimpleNamespace
import pytest
from .support import ingest


def patch_external_models(monkeypatch, ws):
    from graphen_sdk.retrieval import query as module
    monkeypatch.setattr(ws.engine, "_get_query_encoder", lambda: SimpleNamespace(encode=lambda _: [1.0, 0.0]))
    monkeypatch.setattr(module, "_build_llm", lambda config: object())
    monkeypatch.setattr(module, "_synthesize", lambda llm, question, evidence: (
        f"Supported [{evidence[0]['chunk_id']}]", {"cited_chunk_ids": [evidence[0]["chunk_id"]]},
    ))
    return module


@pytest.mark.parametrize("tool", ["vector", "graph"])
def test_default_query_captures_current_once(neo4j_workspace, monkeypatch, tool):
    ws = neo4j_workspace
    patch_external_models(monkeypatch, ws)
    ingest(ws)
    ws.engine.activate_document("pump", "v1", expected_current=None)
    ingest(ws, version="v2", text="P7 uses steel.")
    old = ws.engine.query("material?", tool=tool)
    assert {s.version for c in old.chunks for s in c.sources} == {"v1"}
    change = ws.engine.activate_document("pump", "v2", expected_current="v1")
    current = ws.engine.query("material?", tool=tool)
    historical = ws.engine.query("material?", tool=tool, snapshot_id=old.snapshot_id)
    assert {s.version for c in current.chunks for s in c.sources} == {"v2"}
    assert historical.chunks == old.chunks
    assert historical.snapshot_id == change.before_snapshot_id
    assert old.settings_fingerprint


@pytest.mark.parametrize("tool", ["vector", "graph"])
@pytest.mark.parametrize("agent", ["task_specific", "deepagent"])
def test_agent_attempts_share_one_snapshot(neo4j_workspace, monkeypatch, tool, agent):
    from graphen_sdk.agents import graph, deepagent
    ws = neo4j_workspace
    module = patch_external_models(monkeypatch, ws)
    ingest(ws)
    ws.engine.activate_document("pump", "v1", expected_current=None)
    ingest(ws, version="v2", text="P7 uses steel.")
    def execute(runtime):
        first = runtime.retriever(tool)(query="first", top_k_chunks=3)
        ws.engine.activate_document("pump", "v2", expected_current="v1")
        second = runtime.retriever(tool)(query="second", top_k_chunks=3)
        assert first[0]["sources"][0]["version"] == second[0]["sources"][0]["version"] == "v1"
        return second
    monkeypatch.setattr(graph, "run_agent", lambda state, selected_tool, *, FullAnswer=False, runtime, **kwargs: {
        "synthesis_input": {"accepted_chunks": execute(runtime)}, "worker_results": [],
    })
    monkeypatch.setattr(module, "_check_deepagent_dependency", lambda: None)
    monkeypatch.setattr(deepagent, "Deepagent", lambda question, selected_tool, *, FullAnswer, runtime: {
        "chunks": execute(runtime), "retrieval_trace": {},
    })
    result = ws.engine.query("material?", tool=tool, agent=agent, output="answer", top_k=3)
    assert {s.version for c in result.chunks for s in c.sources} == {"v1"}
    assert result.answer.startswith("Supported")
    assert ws.engine.snapshot().versions == {"pump": "v2"}


def test_result_source_metadata_is_view_scoped(neo4j_workspace, monkeypatch):
    ws = neo4j_workspace
    patch_external_models(monkeypatch, ws)
    ingest(ws, document="pump")
    ingest(ws, document="copy")
    result = ws.engine.query("material?", tool="graph", versions={"copy": "v1"})
    assert len(result.chunks) == 1
    assert [s.document_id for s in result.chunks[0].sources] == ["copy"]
    assert result.model_dump(mode="json")["chunks"][0]["sources"][0]["source"] == {"uri": "copy/v1.txt"}


def test_empty_view_returns_no_evidence_without_synthesis(neo4j_workspace, monkeypatch):
    ws = neo4j_workspace
    module = patch_external_models(monkeypatch, ws)
    monkeypatch.setattr(module, "_synthesize", lambda *args: pytest.fail("empty view synthesized"))
    result = ws.engine.query("question", tool="graph", output="answer")
    assert result.status == "no_evidence"
    assert result.chunks == []
    assert result.snapshot_id


def test_current_activation_does_not_retarget_inflight_query(neo4j_workspace, monkeypatch):
    ws = neo4j_workspace
    module = patch_external_models(monkeypatch, ws)
    ingest(ws)
    ws.engine.activate_document("pump", "v1", expected_current=None)
    ingest(ws, version="v2", text="P7 uses steel.")
    before = ws.engine.snapshot()
    def synthesize(llm, question, evidence):
        ws.engine.activate_document("pump", "v2", expected_current="v1")
        return f"Old evidence [{evidence[0]['chunk_id']}]", {"cited_chunk_ids": [evidence[0]["chunk_id"]]}
    monkeypatch.setattr(module, "_synthesize", synthesize)
    result = ws.engine.query("material?", tool="graph", output="answer")
    assert result.snapshot_id == before.snapshot_id
    assert {s.version for c in result.chunks for s in c.sources} == {"v1"}
    assert ws.engine.snapshot().versions == {"pump": "v2"}


@pytest.mark.parametrize("agent", ["none", "task_specific", "deepagent"])
def test_public_query_preserves_workspace_busy(neo4j_workspace, monkeypatch, agent):
    from graphen_sdk import WorkspaceBusy
    from graphen_sdk.agents import graph, deepagent
    from graphen_sdk.versioning.views import resolve_view
    ws = neo4j_workspace
    module = patch_external_models(monkeypatch, ws)
    ws.engine.config = ws.config.model_copy(update={"versioning": ws.config.versioning.model_copy(update={"projection_cache_size": 1})})
    ingest(ws)
    ws.engine.activate_document("pump", "v1", expected_current=None)
    old = resolve_view(ws.driver, ws.config)
    ingest(ws, version="v2", text="P7 uses steel.")
    ws.engine.activate_document("pump", "v2", expected_current="v1")
    def execute(*args, runtime, **kwargs):
        return runtime.retriever("graph")(query="material?", top_k_chunks=3)
    monkeypatch.setattr(graph, "run_agent", execute)
    monkeypatch.setattr(deepagent, "Deepagent", execute)
    monkeypatch.setattr(module, "_check_deepagent_dependency", lambda: None)
    with ws.driver.session() as session:
        with ws.engine._get_scoped_projections().use(session, old):
            with pytest.raises(WorkspaceBusy):
                ws.engine.query("material?", tool="graph", agent=agent, top_k=3)
    # A transient contention signal must leave the cache usable after release.
    assert ws.engine.query("material?", tool="graph").chunks

"""Real Studio reads must not capture snapshots or advance the selection guard."""
from fastapi.testclient import TestClient
from graphen_studio.api.app import create_app
from .support import ingest
from .test_studio_version_lifecycle import configured, ModelDoubleAdapter


def test_read_only_graph_to_exact_source(neo4j_workspace, tmp_path, monkeypatch):
    ws = neo4j_workspace
    configured(ws, tmp_path, monkeypatch)
    ingest(ws)
    old = ws.engine.activate_document("pump", "v1", expected_current=None).after_snapshot_id
    ingest(ws, version="v2", text="P7 uses steel.")
    ws.engine.activate_document("pump", "v2", expected_current="v1")

    def state():
        with ws.driver.session(database=ws.config.database.name) as session:
            return session.run("""
                MATCH (m:SDKMeta {key:'root'})
                OPTIONAL MATCH (s:CorpusSnapshot)
                RETURN m.selection_guard AS guard, count(s) AS snapshots
            """).single().data()

    before = state()
    app = create_app(tmp_path, adapter_factory=ModelDoubleAdapter)
    with TestClient(app, base_url="http://127.0.0.1:17300/api/v1/") as client:
        client.get("session")
        assert client.get("graph/statistics").json()["entities"] == 2
        assert client.get("graph/explore").json()["edges"][0]["tail"] == "steel"
        edge = client.get("graph/explore", params={"snapshot_id": old}).json()["edges"][0]
        assert edge["tail"] == "ceramic"
        doc = {key: edge[key] for key in ("document_id", "version")}
        source = client.get("documents/inspect", params=doc).json()["items"][0]
        assert source["text"] == edge["evidence_quote"]
        assert client.get("graph/statistics?snapshot_id=missing").status_code == 404
        assert client.get("graph/explore?name=partial").status_code == 422
    assert state() == before

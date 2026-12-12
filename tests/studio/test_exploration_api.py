from fastapi.testclient import TestClient
from graphen_studio.api.app import create_app


def test_exploration_reads(tmp_path, monkeypatch):
    app = create_app(tmp_path)
    with TestClient(app, base_url="http://127.0.0.1:17300") as client:
        root = "/api/v1"
        assert client.get(root + "/graph/statistics").status_code == 401
        client.get(root + "/session")
        assert client.get(root + "/graph/statistics").status_code == 409
        monkeypatch.setattr(app.state.catalog, "read", lambda operation, **kw: dict(op=operation, **kw))
        assert client.get(root + "/graph/statistics?snapshot_id=old").json() == {
            "op": "graph_statistics", "snapshot_id": "old"}
        result = client.get(root + "/graph/explore?name=A&kind=Pump&offset=2").json()
        assert (result["op"], result["name"], result["kind"], result["offset"]) == ("explore_graph", "A", "Pump", 2)
        assert client.get(root + "/graph/explore?limit=101").status_code == 422
        assert client.get(root + "/documents/inspect?version=v1").status_code == 422
        assert client.get(root + "/documents/inspect?document_id=a&version=v1").json()["op"] == "inspect_document"

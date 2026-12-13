"""Studio document management jobs and graph reads against a real SDK workspace."""
from uuid import uuid4
from fastapi.testclient import TestClient
from graphen_studio.api.app import create_app
from graphen_studio.documents import DocumentService
from graphen_studio.models import StudioError
from graphen_studio.worker import Worker
from .test_studio_version_lifecycle import ModelDoubleAdapter, configured, execute, imported

ORIGIN = "http://127.0.0.1:17300"


def test_metadata_deactivate_delete_and_graph_reads(neo4j_workspace, tmp_path, monkeypatch):
    ws = neo4j_workspace
    store, generation = configured(ws, tmp_path, monkeypatch)
    service = DocumentService(store)
    worker = Worker(store, ModelDoubleAdapter)
    app = create_app(tmp_path, adapter_factory=ModelDoubleAdapter)
    client = TestClient(app, base_url=ORIGIN + "/api/v1/")
    headers = {"Origin": ORIGIN, "X-CSRF-Token": client.get("session").json()["csrf_token"]}

    def submit(method, path, body):
        response = getattr(client, method)(path, json=body, headers={**headers, "Idempotency-Key": str(uuid4())})
        assert response.status_code == 202, response.text
        job = execute(worker, store)
        assert job.id == response.json()["job_id"]
        return job, client.get(f"jobs/{job.id}/result").json() if job.result_ref else None

    try:
        imported(service, generation, "v1")
        assert execute(worker, store).state == "completed"
        imported(service, generation, "v2", b"P7 uses steel.")
        assert execute(worker, store).state == "completed"
        v1_manifest = store.import_binding("pump", "v1").prepared_manifest_id
        first, receipt = submit("post", "activations", {"document_id": "pump", "version": "v1", "expected_current": None})
        assert client.put(f"snapshots/{receipt['after_snapshot_id']}/label", json={"label": "Ceramic era"}, headers=headers).status_code == 200

        job, summary = submit("put", "documents/pump/metadata", {"title": "Pump manual", "tags": ["ops"]})
        assert job.state == "completed" and summary["title"] == "Pump manual"
        [listed] = client.get("documents", params={"q": "MANUAL"}).json()["items"]
        assert (listed["title"], listed["tags"], listed["version_count"], listed["current_version"]) == ("Pump manual", ["ops"], 2, "v1")
        overview = client.get("graph/overview").json()
        assert [e["name"] for e in overview["top_entities"]] == ["P7", "ceramic"]
        assert overview["documents"][0]["title"] == "Pump manual"
        graph = client.get("graph/subgraph", params={"name": "P7", "kind": "Pump"}).json()
        assert [n["name"] for n in graph["nodes"]] == ["P7", "ceramic"] and graph["edges"][0]["count"] == 1
        assert client.get("graph/subgraph", params={"snapshot_id": "missing"}).status_code == 404

        refused, _ = submit("post", "deletions", {"document_id": "pump", "version": "v1"})
        assert refused.state == "failed" and refused.error["code"] == "VERSION_IS_CURRENT"
        submit("post", "activations", {"document_id": "pump", "version": "v2", "expected_current": "v1"})
        job, deletion = submit("post", "deletions", {"document_id": "pump", "version": "v1"})
        assert job.state == "completed" and deletion["versions"] == ["v1"] and receipt["after_snapshot_id"] in deletion["removed_snapshot_ids"]
        assert deletion["removed_chunks"] == 1 and deletion["removed_entities"] == 1
        try:
            store.import_binding("pump", "v1")
            raise AssertionError("binding of a deleted version must be removed")
        except StudioError as exc:
            assert exc.status == 404
        snapshots = client.get("snapshots").json()["items"]
        assert receipt["after_snapshot_id"] not in {s["snapshot_id"] for s in snapshots}
        with store.connect() as db:
            assert db.execute("SELECT count(*) FROM snapshot_labels").fetchone()[0] == 0
        assert client.delete(f"preparations/{v1_manifest}", headers=headers).status_code == 204
        assert [n["name"] for n in client.get("graph/subgraph").json()["nodes"]] == ["P7", "steel"]

        stale, _ = submit("post", "deactivations", {"document_id": "pump", "expected_current": "v1"})
        assert stale.state == "failed" and stale.error["code"] == "VERSION_CONFLICT"
        job, deactivation = submit("post", "deactivations", {"document_id": "pump", "expected_current": "v2"})
        assert job.state == "completed" and deactivation["previous_version"] == "v2"
        assert client.get("graph/overview").json()["top_entities"] == []
        job, deletion = submit("post", "deletions", {"document_id": "pump", "version": None, "expected_current": None})
        assert deletion["document_deleted"] and deletion["versions"] == ["v2"]
        assert client.get("documents").json()["items"] == []
        missing, _ = submit("post", "deletions", {"document_id": "pump", "version": None, "expected_current": None})
        assert missing.state == "failed" and missing.error["code"] == "NOT_FOUND"
    finally:
        if worker.adapter:
            worker.adapter.close()

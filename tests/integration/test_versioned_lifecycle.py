"""Acceptance from an installed wheel, with only external models replaced."""
import os
from pathlib import Path
import subprocess


def test_consumer_lifecycle_ingest_activate_query_compare_restart(neo4j_workspace, consumer_python, tmp_path):
    script = tmp_path / "consumer.py"
    script.write_text('''
import json
import sys
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
import graphen_sdk
from graphen_sdk import Engine, VersionNotReady
from graphen_sdk.ingestion.models import ExtractionDocument
from graphen_sdk.retrieval import query
from graphen_sdk.versioning import ingestion
from versioned_hr import run_demo

assert Path(graphen_sdk.__file__).is_relative_to(Path(sys.prefix)), graphen_sdk.__file__
assert (Path(graphen_sdk.__file__).parent / "deployment" / "compose.yaml").is_file()
assert all(hasattr(graphen_sdk, symbol) for symbol in ("Question", "QueryOptions", "ImpactReport", "ReportPersistenceError"))

class Extractor:
    def extract(self, text):
        if text == "bad extraction":
            return {"invalid": True}
        days = "15" if "15" in text else "10"
        return ExtractionDocument.model_validate({"entities": [
            {"id": "policy", "name": "leave", "type": "Policy", "evidence_quote": "leave"},
            {"id": "days", "name": days, "type": "Days", "evidence_quote": days}],
            "assertions": [{"head_id": "policy", "relation": "ALLOWS_DAYS", "tail_id": "days", "evidence_quote": text}]})

class Embedder:
    def embed(self, texts):
        return [[1.0, 0.0] for _ in texts]

class Model:
    def invoke(self, messages):
        if isinstance(messages[0], tuple):
            return SimpleNamespace(content='{"verdict":"changed","reason":"Annual leave changed from 10 to 15 days."}')
        data = json.loads(messages[-1]["content"])
        evidence = data["selected_evidence"]
        days = "15" if "15" in evidence[0]["text"] else "10"
        return SimpleNamespace(content=json.dumps({"final_answer": days + " days [" + evidence[0]["chunk_id"] + "]"}))

with patch.object(ingestion, "build_extractor", lambda config: Extractor()), patch.object(ingestion, "SentenceTransformerEmbedder", lambda config: Embedder()), patch.object(query, "_build_llm", lambda config: Model()), patch("graphen_sdk.impact.runner._build_llm", lambda config: Model()), patch.object(Engine, "_get_query_encoder", lambda self: SimpleNamespace(encode=lambda text: [1.0, 0.0])):
    with Engine.from_config(sys.argv[1]) as engine:
        output = run_demo(engine)
        assert output["current_before_activation"]["sources"][0]["version"] == "v1"
        assert output["historical"]["sources"][0]["version"] == "v1"
        assert output["current"]["sources"][0]["version"] == "v2"
        report = engine.get_report(output["report_id"])
        assert report.state == "complete" and report.counters["affected"] == 1
        assert report.items[0].semantic_change == "changed"
        # Same artifact keeps both independent source occurrences.
        copy = engine.ingest_document(document_id="copy", version="v1", chunks=["Annual leave allowance is 15 days."], source={"uri":"copy.txt"})
        assert copy.version_record.status == "ready"
        engine.activate_document("copy", "v1", expected_current=None)
        chunks = engine.query("Annual leave?", tool="graph").chunks
        assert len(chunks) == 1 and {s.document_id for s in chunks[0].sources} == {"hr-policy", "copy"}
        failed = engine.ingest_document(document_id="hr-policy", version="broken", chunks=["bad extraction"])
        assert failed.version_record.status == "failed"
        try:
            engine.activate_document("hr-policy", "broken", expected_current="v2")
            raise AssertionError("Activated failed version")
        except VersionNotReady:
            pass
        assert engine.snapshot().versions["hr-policy"] == "v2"
    with Engine.from_config(sys.argv[1]) as engine:
        assert engine.get_report(output["report_id"]) == report
        assert engine.get_question_set("hr-core").revision == report.question_set_revision
        assert engine.query("Annual leave?", tool="graph", snapshot_id=report.before_snapshot).chunks[0].sources[0].version == "v1"
print("consumer lifecycle passed")
''')
    # The example is application code, copied out of the checkout for this consumer.
    example = Path(__file__).resolve().parents[2] / "examples" / "versioned_hr.py"
    (tmp_path / "versioned_hr.py").write_text(example.read_text())
    env = os.environ.copy()
    env.pop("PYTHONPATH", None)
    result = subprocess.run([str(consumer_python), str(script), str(neo4j_workspace.path / "graphen.yaml")], cwd=tmp_path, env=env, text=True, capture_output=True)
    assert result.returncode == 0, result.stdout + result.stderr
    assert "consumer lifecycle passed" in result.stdout

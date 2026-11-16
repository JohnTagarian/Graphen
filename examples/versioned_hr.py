"""Hypothetical HR policy; run against a dedicated demo workspace.

Usage: python examples/versioned_hr.py ./hr-workspace
Configure the workspace embedding model and LLM before running.
"""
import argparse
import json
from pathlib import Path
from graphen_sdk import Engine, Question, QueryOptions


def _sources(result):
    return [source.to_dict() for chunk in result.chunks for source in chunk.sources]


def run_demo(engine: Engine) -> dict:
    prepared = engine.ingest_document(document_id="hr-policy", version="v1",
        chunks=["Annual leave allowance is 10 days."], source={"uri": "hr-policy/v1.txt"})
    if prepared.version_record.status != "ready":
        raise RuntimeError(f"Version preparation failed: {prepared.to_dict()}")
    engine.activate_document("hr-policy", "v1", expected_current=engine.snapshot().versions.get("hr-policy"))
    engine.create_question_set("hr-core", name="Core HR questions",
        questions=[Question(id="annual-leave", text="How many days of annual leave are allowed?")],
        options=QueryOptions(tool="graph", agent="none", top_k=5))
    prepared = engine.ingest_document(document_id="hr-policy", version="v2",
        chunks=["Annual leave allowance is 15 days."], source={"uri": "hr-policy/v2.txt"})
    if prepared.version_record.status != "ready":
        raise RuntimeError(f"Version preparation failed: {prepared.to_dict()}")
    still_v1 = engine.query("Annual leave allowance?", tool="graph")
    receipt = engine.activate_document("hr-policy", "v2", expected_current="v1")
    historical = engine.query("Annual leave allowance?", tool="graph", snapshot_id=receipt.before_snapshot_id)
    current = engine.query("Annual leave allowance?", tool="graph")
    report = engine.impact_report(question_set_id="hr-core",
        before_snapshot=receipt.before_snapshot_id, after_snapshot=receipt.after_snapshot_id)
    return {"current_before_activation": {"sources": _sources(still_v1)},
            "historical": {"sources": _sources(historical)}, "current": {"sources": _sources(current)},
            "report_id": report.id, "state": report.state, "counters": report.counters}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("workspace", type=Path)
    args = parser.parse_args()
    with Engine.from_config(args.workspace / "graphen.yaml") as engine:
        print(json.dumps(run_demo(engine), ensure_ascii=False, indent=2))

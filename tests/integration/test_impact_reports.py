from types import SimpleNamespace
import pytest
from graphen_sdk import Engine, Question, QueryOptions, SnapshotNotFound, LLMNotConfiguredError
from graphen_sdk.retrieval.models import RetrievalResult
from .support import ingest


def prepare(ws, monkeypatch, count=2):
    from graphen_sdk.impact import runner
    monkeypatch.setattr(runner, "_build_llm", lambda config: object())
    ingest(ws)
    ws.engine.activate_document("pump", "v1", expected_current=None)
    before = ws.engine.snapshot().snapshot_id
    ingest(ws, version="v2", text="P7 uses steel.")
    ws.engine.activate_document("pump", "v2", expected_current="v1")
    after = ws.engine.snapshot().snapshot_id
    ws.engine.create_question_set("hr", questions=[Question(id=str(i), text=f"Question {i}") for i in range(count)], options=QueryOptions(top_k=3))
    return runner, dict(question_set_id="hr", before_snapshot=before, after_snapshot=after)


def answer(question, view, text="same"):
    return RetrievalResult(status="ok", question=question, tool="graph", agent="none", output="answer", answer=text,
                           chunks=[], corpus_revision=1, snapshot_id=view.snapshot.snapshot_id)


def test_runner_pins_set_views_and_settings(neo4j_workspace, monkeypatch):
    ws = neo4j_workspace
    runner, kwargs = prepare(ws, monkeypatch)
    calls = []
    def query(engine, question, *, view, config, llm, **options):
        calls.append((question, view.snapshot.snapshot_id, config, llm, options))
        if len(calls) == 1:
            engine.replace_question_set("hr", expected_revision=1, questions=[Question(id="new", text="New question")], options=QueryOptions(top_k=1))
            engine.activate_document("pump", "v1", expected_current="v2")
        return answer(question, view)
    monkeypatch.setattr(runner, "query_snapshot", query)
    report = ws.engine.impact_report(**kwargs)
    assert report.state == "complete"
    assert report.question_set_revision == 1
    assert [c[0] for c in calls] == ["Question 0", "Question 0", "Question 1", "Question 1"]
    assert [c[1] for c in calls] == [kwargs["before_snapshot"], kwargs["after_snapshot"]] * 2
    assert all(c[2] is calls[0][2] and c[3] is calls[0][3] and c[4]["top_k"] == 3 for c in calls)
    with Engine(ws.config) as reopened:
        assert reopened.get_report(report.id) == report
        assert reopened.get_question_set("hr", revision=1).questions == report.questions
        assert reopened.list_reports(question_set_id="hr")[0] == report.summary()
    assert ws.engine.impact_report(**kwargs).id != report.id


def test_report_persists_each_item_before_next_query(neo4j_workspace, monkeypatch):
    ws = neo4j_workspace
    runner, kwargs = prepare(ws, monkeypatch)
    calls = []
    def query(engine, question, *, view, **options):
        if len(calls) == 2:
            stored = engine.get_report(engine.list_reports()[0].id)
            assert stored.state == "running" and len(stored.items) == 1
        calls.append(question)
        return answer(question, view)
    monkeypatch.setattr(runner, "query_snapshot", query)
    assert ws.engine.impact_report(**kwargs).state == "complete"


@pytest.mark.parametrize("failure", ["query", "verifier"])
def test_query_failure_or_verifier_failure_is_partial(neo4j_workspace, monkeypatch, failure):
    ws = neo4j_workspace
    runner, kwargs = prepare(ws, monkeypatch)
    def query(engine, question, *, view, **options):
        if question == "Question 1" and view.snapshot.snapshot_id == kwargs["after_snapshot"]:
            if failure == "query":
                raise RuntimeError("query failed")
            return answer(question, view, "changed")
        return answer(question, view)
    monkeypatch.setattr(runner, "query_snapshot", query)
    report = ws.engine.impact_report(**kwargs)
    assert report.state == "partial" and report.counters["errors"] == 1
    assert report.items[1].before is not None
    assert report.items[1].after_error if failure == "query" else report.items[1].comparison_error
    # All questions failing yields a failed execution, not an empty successful report.
    monkeypatch.setattr(runner, "query_snapshot", lambda *args, **kw: (_ for _ in ()).throw(RuntimeError("all failed")))
    assert ws.engine.impact_report(**kwargs).state == "failed"


def test_structured_uncertain_can_complete(neo4j_workspace, monkeypatch):
    ws = neo4j_workspace
    runner, kwargs = prepare(ws, monkeypatch, count=1)
    monkeypatch.setattr(runner, "_build_llm", lambda config: SimpleNamespace(invoke=lambda messages: SimpleNamespace(content='{"verdict":"uncertain","reason":"Insufficient context"}')))
    monkeypatch.setattr(runner, "query_snapshot", lambda engine, question, *, view, **opts: answer(question, view, view.snapshot.snapshot_id))
    report = ws.engine.impact_report(**kwargs)
    assert report.state == "complete" and report.counters["uncertain"] == 1


def test_interrupted_report_remains_readable(neo4j_workspace, monkeypatch):
    ws = neo4j_workspace
    runner, kwargs = prepare(ws, monkeypatch)
    calls = []
    def query(engine, question, *, view, **opts):
        if len(calls) == 2:
            raise KeyboardInterrupt()
        calls.append(question)
        return answer(question, view)
    monkeypatch.setattr(runner, "query_snapshot", query)
    with pytest.raises(KeyboardInterrupt):
        ws.engine.impact_report(**kwargs)
    report = ws.engine.get_report(ws.engine.list_reports()[0].id)
    assert report.state == "running" and len(report.items) == 1 and report.finished_at is None


def test_limit_and_preflight_fail_before_llm_calls(neo4j_workspace, monkeypatch):
    ws = neo4j_workspace
    runner, kwargs = prepare(ws, monkeypatch)
    monkeypatch.setattr(runner, "_build_llm", lambda config: pytest.fail("LLM configured before preflight"))
    with pytest.raises(SnapshotNotFound):
        ws.engine.impact_report(**{**kwargs, "after_snapshot": "missing"})
    ws.engine.config = ws.config.model_copy(update={"impact": ws.config.impact.model_copy(update={"max_questions": 1})})
    with pytest.raises(ValueError, match="max_questions"):
        ws.engine.impact_report(**kwargs)
    assert ws.engine.list_reports() == []
    ws.engine.config = ws.config
    from graphen_sdk.retrieval.query import _build_llm
    monkeypatch.setattr(runner, "_build_llm", _build_llm)
    with pytest.raises(LLMNotConfiguredError):
        ws.engine.impact_report(**kwargs)
    assert ws.engine.list_reports() == []


def test_persistence_failure_keeps_committed_items(neo4j_workspace, monkeypatch):
    from graphen_sdk.impact.models import ReportPersistenceError
    ws = neo4j_workspace
    runner, kwargs = prepare(ws, monkeypatch)
    monkeypatch.setattr(runner, "query_snapshot", lambda engine, question, *, view, **opts: answer(question, view))
    original = runner.save_item
    def fail(driver, config, report_id, item):
        if item.question.id == "1":
            raise RuntimeError("store unavailable")
        original(driver, config, report_id, item)
    monkeypatch.setattr(runner, "save_item", fail)
    with pytest.raises(ReportPersistenceError) as error:
        ws.engine.impact_report(**kwargs)
    report = ws.engine.get_report(error.value.report_id)
    assert report.state == "running" and len(report.items) == 1


def test_on_created_runs_after_commit_before_queries(neo4j_workspace, monkeypatch):
    ws = neo4j_workspace
    runner, kwargs = prepare(ws, monkeypatch, count=1)
    observed, queries = [], []
    def observer(report_id):
        with Engine(ws.config) as reopened:
            report = reopened.get_report(report_id)
            assert report.state == 'running' and report.items == []
        assert queries == []
        observed.append(report_id)
    def query(engine, question, *, view, **opts):
        assert len(observed) == 1
        queries.append(question)
        return answer(question, view)
    monkeypatch.setattr(runner, 'query_snapshot', query)
    report = ws.engine.impact_report(**kwargs, on_created=observer)
    assert observed == [report.id] and len(queries) == 2
    assert report.state == 'complete'


def test_observer_failure_preserves_report_and_runs_no_questions(neo4j_workspace, monkeypatch):
    from graphen_sdk import ReportObserverError
    ws = neo4j_workspace
    runner, kwargs = prepare(ws, monkeypatch, count=1)
    monkeypatch.setattr(runner, 'query_snapshot', lambda *a, **kw: pytest.fail('query after failed observer'))
    def observer(report_id):
        assert ws.engine.get_report(report_id).items == []
        raise RuntimeError('observer unavailable')
    with pytest.raises(ReportObserverError) as error:
        ws.engine.impact_report(**kwargs, on_created=observer)
    report = ws.engine.get_report(error.value.report_id)
    assert report.state == 'running' and report.items == [] and report.finished_at is None
    assert isinstance(error.value.__cause__, RuntimeError)

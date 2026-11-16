from concurrent.futures import ThreadPoolExecutor
import pytest
from graphen_sdk import Engine
from graphen_sdk.versioning.errors import VersionConflict


def questions(text="How many leave days?"):
    from graphen_sdk import Question
    return [Question(id="annual-leave", text=text)]


def test_question_set_survives_engine_restart(neo4j_workspace):
    ws = neo4j_workspace
    original = ws.engine.create_question_set("hr", questions=questions())
    with Engine(ws.config) as reopened:
        restored = reopened.get_question_set("hr")
        assert restored == original
        assert [q.id for q in reopened.list_question_sets()] == ["hr"]


def test_create_is_idempotent_but_never_overwrites(neo4j_workspace):
    ws = neo4j_workspace
    first = ws.engine.create_question_set("hr", questions=questions())
    assert ws.engine.create_question_set("hr", questions=questions()) == first
    with pytest.raises(VersionConflict):
        ws.engine.create_question_set("hr", questions=questions("Changed question"))
    assert ws.engine.get_question_set("hr").revision == 1


def test_replace_compare_and_swap_preserves_prior_revision(neo4j_workspace):
    ws = neo4j_workspace
    first = ws.engine.create_question_set("hr", questions=questions())
    def replace(text):
        try:
            ws.engine.replace_question_set("hr", questions=questions(text), expected_revision=1)
            return "won"
        except VersionConflict:
            return "lost"
    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(replace, ["new one", "new two"])) == ["lost", "won"]
    assert ws.engine.get_question_set("hr").revision == 2
    assert ws.engine.get_question_set("hr", revision=1) == first


def test_retrieval_settings_are_frozen_in_revision(neo4j_workspace):
    from graphen_sdk import QueryOptions
    ws = neo4j_workspace
    first = ws.engine.create_question_set("hr", questions=questions(), options=QueryOptions(tool="vector", top_k=5))
    changed_config = ws.config.model_copy(update={"retrieval": ws.config.retrieval.model_copy(update={"per_search_k": 20})})
    with Engine(changed_config) as reopened:
        updated = reopened.replace_question_set("hr", questions=questions("new"), expected_revision=1)
    assert updated.options == first.options
    assert updated.options.retrieval.per_search_k == 10


def test_unicode_document_identifier_activates_consistently(neo4j_workspace):
    from .support import ingest
    ws = neo4j_workspace
    ingest(ws, document="cafe\u0301")
    ws.engine.activate_document("café", "v1", expected_current=None)
    assert ws.engine.snapshot().versions == {"café": "v1"}


def test_removing_question_preserves_old_revision_and_bounded_listing(neo4j_workspace):
    from graphen_sdk import Question
    ws = neo4j_workspace
    ws.engine.create_question_set("hr", questions=questions() + [Question(id="notice", text="How much notice?")])
    ws.engine.replace_question_set("hr", questions=questions(), expected_revision=1)
    assert len(ws.engine.get_question_set("hr", revision=1).questions) == 2
    assert len(ws.engine.get_question_set("hr").questions) == 1
    ws.engine.create_question_set("other", questions=questions())
    assert [s.id for s in ws.engine.list_question_sets(limit=1, offset=1)] == ["other"]
    with pytest.raises(ValueError):
        ws.engine.list_question_sets(limit=0)

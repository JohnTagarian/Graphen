"""Blocking report execution against pinned questions, views, and settings."""
from ..questions.store import get_question_set, _options
from ..retrieval.query import query_snapshot, query_settings_fingerprint, _build_llm, _check_deepagent_dependency
from ..versioning.identity import identity
from ..versioning.store import require_versioning
from ..versioning.views import resolve_view
from .compare import compare_results
from .models import QuestionImpact, ReportPersistenceError, ReportObserverError
from .store import create_report, save_item, finish_report


def run_impact_report(engine, *, question_set_id, before_snapshot, after_snapshot, question_set_revision=None, on_created=None):
    config = engine.config
    require_versioning(config)
    revision = get_question_set(engine, question_set_id, revision=question_set_revision)
    if len(revision.questions) > config.impact.max_questions:
        raise ValueError(f"Question set exceeds impact.max_questions ({config.impact.max_questions})")
    options = _options(config, revision.options)
    config = config.model_copy(update={"retrieval": options.retrieval})
    before = resolve_view(engine._driver, config, snapshot_id=before_snapshot)
    after = resolve_view(engine._driver, config, snapshot_id=after_snapshot)
    if options.agent == "deepagent":
        _check_deepagent_dependency()
    llm = _build_llm(config)
    query_options = dict(tool=options.tool, agent=options.agent, output="answer", top_k=options.top_k)
    settings = {
        "fingerprint": identity("impact_settings", {"query": query_settings_fingerprint(config, **query_options), "comparer_version": 1}),
        "model_settings": {"llm": config.llm.model_dump(mode="json", exclude={"api_key_key"}) if config.llm else None,
                           "temperature": 0, "synthesis_version": 1, "comparer_version": 1},
    }
    report = create_report(engine._driver, config, set_revision=revision, before=before, after=after, settings=settings)
    if on_created is not None:
        try:
            on_created(report.id)
        except Exception as exc:
            raise ReportObserverError(report.id, "creation observer failed; report remains stored") from exc
    for question in revision.questions:
        values, errors = {}, {}
        for side, view in (("before", before), ("after", after)):
            try:
                values[side] = query_snapshot(engine, question.text, view=view, config=config, llm=llm, **query_options)
            except Exception as exc:
                errors[f"{side}_error"] = f"{type(exc).__name__}: {exc}"
        if errors:
            item = QuestionImpact.query_error(question, **values, **errors)
        else:
            item = compare_results(question, values["before"], values["after"], llm=llm)
        try:
            save_item(engine._driver, config, report.id, item)
        except Exception as exc:
            raise ReportPersistenceError(report.id, "could not checkpoint item; prior items remain stored") from exc
    try:
        return finish_report(engine._driver, config, report.id)
    except Exception as exc:
        raise ReportPersistenceError(report.id, "could not finalize execution; inspect its stored state") from exc

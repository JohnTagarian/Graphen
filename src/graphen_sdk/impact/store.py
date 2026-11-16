"""Durable report checkpoints; readers never finalize interrupted work."""
from datetime import datetime, timezone
from uuid import uuid4
from pydantic import TypeAdapter
from ..questions.models import validate_page
from ..versioning.models import Identifier
from ..versioning.store import require_versioning
from .compare import summarize_items
from .models import ImpactReport, ImpactReportSummary, ReportNotFound, ReportPersistenceError


def create_report(driver, config, *, set_revision, before, after, settings):
    report = ImpactReport(
        id=uuid4().hex, question_set_id=set_revision.id, question_set_revision=set_revision.revision,
        before_snapshot=before.snapshot.snapshot_id, after_snapshot=after.snapshot.snapshot_id,
        settings_fingerprint=settings["fingerprint"], query_options=set_revision.options,
        model_settings=settings["model_settings"], questions=set_revision.questions,
        counters=summarize_items([]), created_at=datetime.now(timezone.utc),
    )
    try:
        with driver.session(database=config.database.name) as session:
            session.execute_write(lambda tx: tx.run(
                "CREATE (r:ImpactReport {id:$id,set_id:$set_id,created_at:$created_at,guard:0,record_json:$record,summary_json:$summary})",
                id=report.id, set_id=report.question_set_id, created_at=report.created_at.isoformat(),
                record=report.model_dump_json(), summary=report.summary().model_dump_json(),
            ).consume())
    except Exception as exc:
        raise ReportPersistenceError(report.id, "could not create execution") from exc
    return report


def _read(tx, report_id, *, lock=False):
    row = tx.run("MATCH (r:ImpactReport {id:$id}) " + ("SET r.guard=r.guard+1 " if lock else "") +
                 "RETURN r.record_json AS record", id=report_id).single()
    if row is None:
        raise ReportNotFound(f"Unknown report: {report_id}")
    return ImpactReport.model_validate_json(row["record"])


def _write(tx, report):
    tx.run("MATCH (r:ImpactReport {id:$id}) SET r.record_json=$record,r.summary_json=$summary",
           id=report.id, record=report.model_dump_json(), summary=report.summary().model_dump_json()).consume()


def save_item(driver, config, report_id, item):
    def save(tx):
        report = _read(tx, report_id, lock=True)
        if report.state != "running":
            raise ValueError("Finished reports are immutable")
        for old in report.items:
            if old.question.id == item.question.id:
                if old != item:
                    raise ValueError("A committed item is immutable")
                return
        index = len(report.items)
        if index >= len(report.questions) or report.questions[index] != item.question:
            raise ValueError("Report item does not match the next pinned question")
        items = [*report.items, item]
        _write(tx, report.model_copy(update={"items": items, "counters": summarize_items(items)}))
    with driver.session(database=config.database.name) as session:
        session.execute_write(save)


def finish_report(driver, config, report_id):
    def finish(tx):
        report = _read(tx, report_id, lock=True)
        if report.state != "running":
            return report
        if len(report.items) != len(report.questions):
            raise ValueError("Cannot finalize an incomplete report")
        errors = report.counters["errors"]
        state = "failed" if errors == len(report.items) else "partial" if errors else "complete"
        report = report.model_copy(update={"state": state, "finished_at": datetime.now(timezone.utc)})
        _write(tx, report)
        return report
    with driver.session(database=config.database.name) as session:
        return session.execute_write(finish)


def get_report(engine, report_id):
    require_versioning(engine.config)
    report_id = TypeAdapter(Identifier).validate_python(report_id)
    engine.setup()
    with engine._driver.session(database=engine.config.database.name) as session:
        return _read(session, report_id)


def list_reports(engine, *, question_set_id=None, limit=100, offset=0):
    require_versioning(engine.config)
    validate_page(limit, offset)
    if question_set_id is not None:
        question_set_id = TypeAdapter(Identifier).validate_python(question_set_id)
    engine.setup()
    with engine._driver.session(database=engine.config.database.name) as session:
        rows = session.run("MATCH (r:ImpactReport) WHERE $set_id IS NULL OR r.set_id=$set_id "
                           "RETURN r.summary_json AS summary ORDER BY r.created_at DESC,r.id SKIP $offset LIMIT $limit",
                           set_id=question_set_id, limit=limit, offset=offset)
        return [ImpactReportSummary.model_validate_json(row["summary"]) for row in rows]

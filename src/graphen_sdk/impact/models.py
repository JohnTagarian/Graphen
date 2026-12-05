"""Serializable reports distinguish execution failure from uncertainty."""
from datetime import datetime
from typing import Literal
from pydantic import Field
from ..questions.models import Question, QueryOptions
from ..retrieval.models import RetrievalResult
from ..versioning.models import FrozenModel, Identifier
from ..versioning.errors import VersioningError


class ReportNotFound(VersioningError):
    """The report ID does not exist."""


class ReportPersistenceError(VersioningError):
    """Execution stopped; previously committed items remain readable."""
    def __init__(self, report_id: str, message: str):
        self.report_id = report_id
        super().__init__(f"Report {report_id}: {message}")


class ReportObserverError(VersioningError):
    """Creation observer failed after the report was durably committed."""
    def __init__(self, report_id: str, message: str):
        self.report_id = report_id
        super().__init__(f"Report {report_id}: {message}")


class SemanticComparison(FrozenModel):
    verdict: Literal["changed", "equivalent", "uncertain"]
    reason: Identifier


class QuestionImpact(FrozenModel):
    question: Question
    execution_status: Literal["ok", "error"] = "ok"
    before: RetrievalResult | None = None
    after: RetrievalResult | None = None
    before_error: str | None = None
    after_error: str | None = None
    comparison_error: str | None = None
    availability_transition: str | None = None
    evidence_changed: bool | None = None
    ranking_changed: bool | None = None
    answer_text_changed: bool | None = None
    semantic_change: Literal["changed", "equivalent", "uncertain", "not_evaluated"] = "not_evaluated"
    semantic_reason: str | None = None

    @classmethod
    def query_error(cls, question, *, before=None, after=None, before_error=None, after_error=None):
        return cls(question=question, execution_status="error", before=before, after=after,
                   before_error=before_error, after_error=after_error)


class ImpactReportSummary(FrozenModel):
    id: Identifier
    state: Literal["running", "complete", "partial", "failed"] = "running"
    question_set_id: Identifier
    question_set_revision: int = Field(ge=1)
    before_snapshot: Identifier
    after_snapshot: Identifier
    settings_fingerprint: Identifier
    counters: dict[str, int] = Field(default_factory=dict)
    created_at: datetime
    finished_at: datetime | None = None


class ImpactReport(ImpactReportSummary):
    query_options: QueryOptions
    model_settings: dict
    questions: list[Question]
    items: list[QuestionImpact] = Field(default_factory=list)

    def summary(self) -> ImpactReportSummary:
        return ImpactReportSummary.model_validate(self.model_dump(include=set(ImpactReportSummary.model_fields)))

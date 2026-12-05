"""Frozen durable Studio records; secrets live only in private files."""
from datetime import datetime, timezone
from typing import Any, Literal
from pydantic import BaseModel, ConfigDict, Field


def utcnow() -> str:
    return datetime.now(timezone.utc).isoformat()


class Record(BaseModel):
    model_config = ConfigDict(frozen=True, extra='forbid')


class StudioError(Exception):
    def __init__(self, code: str, message: str, status: int = 400, *, retryable=False, details=None, job_id=None):
        super().__init__(message)
        self.code, self.status, self.retryable = code, status, retryable
        self.details, self.job_id = details or {}, job_id

    def public(self):
        return dict(code=self.code, message=str(self), retryable=self.retryable,
                    job_id=self.job_id, details=self.details)


class Installation(Record):
    workspace_id: str
    name: str = 'Graphen workspace'
    active_generation: str | None = None
    pinned_embedding_fingerprint: str | None = None
    setup_state: str = 'new'
    bootstrap_version: int = 1


class ConfigGeneration(Record):
    id: str
    created_at: str = Field(default_factory=utcnow)
    state: Literal['candidate','active','retired','rejected'] = 'candidate'
    config_relative_path: str
    public_settings: dict


class Upload(Record):
    id: str
    original_name: str
    size: int
    sha256: str
    relative_path: str
    created_at: str = Field(default_factory=utcnow)


class PreparedChunk(Record):
    input_index: int = Field(ge=0)
    text: str
    page_number: int | None = None
    source_start: int = Field(ge=0)
    source_end: int = Field(gt=0)


class PreparedManifest(Record):
    manifest_id: str
    upload_id: str
    parser_version: str
    chunker_version: str
    config: dict
    normalized_pages_path: str
    chunks_path: str
    warnings: list[dict] = Field(default_factory=list)
    chunk_count: int
    created_at: str = Field(default_factory=utcnow)


class ImportBinding(Record):
    document_id: str
    version: str
    prepared_manifest_id: str
    expected_sdk_manifest_id: str
    initial_generation: str
    source: dict


class ResultRef(Record):
    kind: str
    id: str


class Job(Record):
    id: str
    kind: str
    state: Literal['queued','running','completed','failed','interrupted']
    stage: str
    config_generation: str | None
    created_at: str
    started_at: str | None = None
    finished_at: str | None = None
    result_ref: ResultRef | None = None
    report_id: str | None = None
    error: dict | None = None
    retry_of: str | None = None
    payload: dict = Field(default_factory=dict, exclude=True)


class JobRef(Record):
    job_id: str
    state: str = 'queued'
    poll_url: str


class QueryExecution(Record):
    id: str
    job_id: str
    config_generation: str
    snapshot_id: str
    elapsed_ms: int = Field(ge=0)
    result: dict
    created_at: str = Field(default_factory=utcnow)


class OperationOutcome(Record):
    state: Literal['completed','failed'] = 'completed'
    result_ref: ResultRef | None = None
    error: dict | None = None


class RecoveryObservation(Record):
    observed_at: str = Field(default_factory=utcnow)
    domain_state: str
    can_confirm_domain_success: bool = False
    retry_action: str | None = None
    message: str


class EvidenceView(Record):
    text: str
    source: dict
    upload_id: str | None = None
    page_number: int | None = None
    source_start: int | None = None
    source_end: int | None = None

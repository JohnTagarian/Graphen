"""Serializable version, occurrence, and corpus selection contracts."""
from typing import Annotated, Literal
import unicodedata
from pydantic import BaseModel, ConfigDict, Field, AfterValidator, field_validator
from ..ingestion.models import ItemOutcome
from .identity import normalize_json


def nonblank(value: str) -> str:
    if not value.strip():
        raise ValueError("Identifier or text must not be blank")
    return unicodedata.normalize("NFC", value)


Identifier = Annotated[str, Field(strict=True, min_length=1), AfterValidator(nonblank)]


class FrozenModel(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    def to_dict(self) -> dict:
        return self.model_dump(mode="json")


class EvidenceSource(FrozenModel):
    occurrence_id: Identifier
    document_id: Identifier
    version: Identifier
    input_index: int = Field(ge=0, strict=True)
    source: dict = Field(default_factory=dict)

    @field_validator("source", mode="before")
    @classmethod
    def json_source(cls, value):
        return normalize_json(value)


class DocumentVersionRecord(FrozenModel):
    document_id: Identifier
    version: Identifier
    manifest_id: Identifier
    status: Literal["ingesting", "ready", "failed"]
    source: dict = Field(default_factory=dict)
    outcomes: list[ItemOutcome] = Field(default_factory=list)


class DocumentSummary(FrozenModel):
    document_id: Identifier
    current_version: Identifier | None = None
    title: str | None = None
    description: str | None = None
    tags: list[str] = Field(default_factory=list)
    version_count: int = 0
    updated_at: str | None = None


class VersionIngestionReport(FrozenModel):
    version_record: DocumentVersionRecord
    input_count: int
    inserted_count: int
    skipped_count: int
    failed_count: int


class CorpusSnapshot(FrozenModel):
    snapshot_id: Identifier
    versions: dict[str, str] = Field(default_factory=dict)
    manifest_ids: dict[str, str] = Field(default_factory=dict)


class CorpusView(FrozenModel):
    snapshot: CorpusSnapshot
    embedding_fingerprint: Identifier


class ActivationReceipt(FrozenModel):
    document_id: Identifier
    previous_version: str | None
    current_version: Identifier
    before_snapshot_id: Identifier
    after_snapshot_id: Identifier


class DeactivationReceipt(FrozenModel):
    document_id: Identifier
    previous_version: Identifier
    before_snapshot_id: Identifier
    after_snapshot_id: Identifier


class DeletionReceipt(FrozenModel):
    document_id: Identifier
    versions: list[str]
    document_deleted: bool
    removed_snapshot_ids: list[str] = Field(default_factory=list)
    removed_chunks: int = 0
    removed_assertions: int = 0
    removed_entities: int = 0

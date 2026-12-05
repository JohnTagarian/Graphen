from typing import Annotated
from fastapi import Query
from pydantic import BaseModel, ConfigDict


class RequestModel(BaseModel):
    model_config=ConfigDict(extra='forbid',str_strip_whitespace=True)


Limit=Annotated[int,Query(ge=1,le=100)]
Offset=Annotated[int,Query(ge=0)]

from typing import Literal
from pydantic import Field, SecretStr, model_validator
from graphen_sdk.config import EmbeddingConfig


class ProviderInput(RequestModel):
    provider: Literal['openrouter','openai','openai-compatible']
    model: str = Field(min_length=1)
    base_url: str | None = None
    api_key: SecretStr | None = None
    reuse_key_from_generation: str | None = None

    @model_validator(mode='after')
    def key_choice(self):
        if (self.api_key is None)==(self.reuse_key_from_generation is None):
            raise ValueError('Provide a key or an explicit generation to reuse')
        return self


class CandidateInput(RequestModel):
    name: str = Field(min_length=1,max_length=200)
    embedding: EmbeddingConfig
    llm: ProviderInput | None = None


class CandidateRef(RequestModel):
    candidate_id: str
    retry_of: str | None = None


class PrepareInput(RequestModel):
    retry_of: str | None = None
    chunk_size: int = Field(default=1200,ge=200,le=4000)
    overlap: int = Field(default=150,ge=0,le=500)

    @model_validator(mode='after')
    def overlap_bound(self):
        if self.overlap>=self.chunk_size:raise ValueError('Overlap must be smaller than size')
        return self

from graphen_sdk.versioning.models import Identifier
DomainIdentifier=Identifier


class DomainRequest(RequestModel):
    model_config=ConfigDict(extra='forbid',str_strip_whitespace=False)


class ImportInput(DomainRequest):
    manifest_id: str
    document_id: DomainIdentifier
    version: DomainIdentifier
    config_generation: str
    acknowledged_warning_ids: list[str] = Field(default_factory=list)
    retry_of: str | None = None


class ActivationInput(DomainRequest):
    document_id: DomainIdentifier
    version: DomainIdentifier
    expected_current: DomainIdentifier | None
    retry_of: str | None = None


class SnapshotInput(RequestModel):
    label: str | None = Field(default=None,max_length=200)
    retry_of: str | None = None


class QueryInput(RequestModel):
    question: str = Field(min_length=1,max_length=20000)
    tool: Literal['graph','vector'] = 'graph'
    output: Literal['answer','chunks'] = 'answer'
    top_k: int = Field(default=5,ge=1,le=100,strict=True)
    snapshot_id: DomainIdentifier | None = None
    retry_of: str | None = None


class StudioQuestion(DomainRequest):
    id: Identifier
    text: Identifier = Field(max_length=20000)


class StudioQueryOptions(RequestModel):
    tool: Literal['graph','vector'] = 'graph'
    agent: Literal['none'] = 'none'
    top_k: int = Field(default=5,ge=1,le=100,strict=True)


class QuestionSetCreate(DomainRequest):
    id: Identifier
    name: Identifier
    questions: list[StudioQuestion] = Field(min_length=1,max_length=100)
    options: StudioQueryOptions = Field(default_factory=StudioQueryOptions)
    retry_of: str | None = None

    @model_validator(mode='after')
    def unique_questions(self):
        if len({q.id for q in self.questions})!=len(self.questions):raise ValueError('Question IDs must be unique')
        return self


class QuestionSetReplace(QuestionSetCreate):
    expected_revision: int = Field(ge=1,strict=True)


class ReportInput(DomainRequest):
    question_set_id: Identifier
    question_set_revision: int = Field(ge=1,strict=True)
    before_snapshot: Identifier
    after_snapshot: Identifier
    retry_of: str | None = None

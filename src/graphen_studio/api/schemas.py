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


class PrepareInput(RequestModel):
    chunk_size: int = Field(default=1200,ge=200,le=4000)
    overlap: int = Field(default=150,ge=0,le=500)

    @model_validator(mode='after')
    def overlap_bound(self):
        if self.overlap>=self.chunk_size:raise ValueError('Overlap must be smaller than size')
        return self

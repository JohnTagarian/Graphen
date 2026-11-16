"""Validated questions and frozen retrieval options for repeatable reports."""
from typing import Literal
from pydantic import Field, TypeAdapter
from ..config import RetrievalConfig
from ..versioning.models import FrozenModel, Identifier
from ..versioning.errors import VersioningError, VersionConflict


class QuestionSetNotFound(VersioningError):
    """The requested question set or revision does not exist."""


class QuestionSetConflict(VersionConflict):
    """An expected revision or immutable create payload differs."""


class Question(FrozenModel):
    id: Identifier
    text: Identifier


class QueryOptions(FrozenModel):
    tool: Literal["graph", "vector"] = "graph"
    agent: Literal["none", "task_specific", "deepagent"] = "none"
    top_k: int = Field(default=10, ge=1, strict=True)
    retrieval: RetrievalConfig | None = None


class QuestionSetRevision(FrozenModel):
    id: Identifier
    name: Identifier
    revision: int = Field(ge=1, strict=True)
    questions: list[Question] = Field(min_length=1)
    options: QueryOptions
    fingerprint: Identifier


def validate_questions(questions) -> list[Question]:
    values = TypeAdapter(list[Question]).validate_python(questions)
    if not values or len({q.id for q in values}) != len(values):
        raise ValueError("Provide a nonempty question list with unique IDs")
    return values


def validate_revision(revision):
    if isinstance(revision, bool) or not isinstance(revision, int) or revision < 1:
        raise ValueError("revision must be a positive integer")
    return revision


def validate_page(limit, offset):
    if isinstance(limit, bool) or not isinstance(limit, int) or not 1 <= limit <= 1000:
        raise ValueError("limit must be between 1 and 1000")
    if isinstance(offset, bool) or not isinstance(offset, int) or offset < 0:
        raise ValueError("offset must be a nonnegative integer")

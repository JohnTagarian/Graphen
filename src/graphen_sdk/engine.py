"""Public entry point for SDK database setup and text ingestion."""

from __future__ import annotations

from pathlib import Path
from threading import RLock
from typing import TYPE_CHECKING, Literal

from neo4j import GraphDatabase

from .config import SDKConfig
from .database import SetupReport, setup_database
from .ingestion.embedding import Embedder, SentenceTransformerEmbedder
from .ingestion.extract import LLMExtractor, build_extractor
from .ingestion.models import IngestionReport
from .ingestion.pipeline import ingest_texts

if TYPE_CHECKING:
    from .retrieval.models import RetrievalResult


class Engine:
    def __init__(self, config: SDKConfig) -> None:
        self.config = config
        self._driver = None
        self._driver_lock = RLock()
        self._query_encoder = None
        self._query_encoder_lock = RLock()
        self._projection_lock = RLock()
        self._scoped_projections = None
        from .retrieval.triple_cache import TripleVectorCache

        self._triple_cache = TripleVectorCache()

    @classmethod
    def from_config(cls, path: str | Path) -> Engine:
        return cls(SDKConfig.from_file(path))

    def _get_driver(self):
        with self._driver_lock:
            if self._driver is None:
                self._driver = GraphDatabase.driver(
                    self.config.database.uri,
                    auth=(self.config.database.user, self.config.database_password()),
                )
            return self._driver

    def setup(self) -> SetupReport:
        driver = self._get_driver()
        try:
            return setup_database(self.config, driver)
        except Exception:
            self.close()
            raise

    def query(
        self,
        question: str,
        *,
        tool: Literal["vector", "graph"] = "vector",
        agent: Literal["none", "task_specific", "deepagent"] = "none",
        output: Literal["chunks", "answer"] = "chunks",
        top_k: int = 10,
        versions: dict[str, str] | None = None,
        snapshot_id: str | None = None,
    ) -> RetrievalResult:
        """Retrieve evidence or one grounded answer from a finalized corpus."""
        from .retrieval.query import query_engine

        return query_engine(
            self,
            question,
            tool=tool,
            agent=agent,
            output=output,
            top_k=top_k,
            versions=versions,
            snapshot_id=snapshot_id,
        )

    def _get_query_encoder(self):
        with self._query_encoder_lock:
            if self._query_encoder is None:
                from .retrieval.encoder import QueryEncoder

                self._query_encoder = QueryEncoder(self.config.embedding)
            return self._query_encoder

    def ingest(
        self,
        texts: list[str],
        *,
        extractor: LLMExtractor | None = None,
        embedder: Embedder | None = None,
    ) -> IngestionReport:
        """Extract, embed and publish plain text chunks to this knowledge base."""
        if self.config.versioning.enabled:
            raise ValueError("Use ingest_document with document_id and version in a versioned workspace")
        if not isinstance(texts, list):
            raise TypeError("Engine.ingest expects a list of text chunks")
        has_valid_text = any(
            isinstance(text, str) and bool(text.strip()) for text in texts
        )
        selected_extractor = extractor
        if selected_extractor is None and has_valid_text:
            selected_extractor = build_extractor(self.config)
        self.setup()
        selected_embedder = embedder
        if selected_embedder is None and has_valid_text:
            selected_embedder = SentenceTransformerEmbedder(self.config.embedding)
        if self._driver is None:  # setup() either opens it or raises
            raise RuntimeError("SDK database driver is unavailable")
        return ingest_texts(
            self._driver,
            self.config,
            texts,
            extractor=selected_extractor,
            embedder=selected_embedder,
        )

    def close(self) -> None:
        with self._driver_lock:
            if self._driver is not None:
                if self._scoped_projections is not None:
                    from .versioning.errors import WorkspaceBusy
                    try:
                        with self._driver.session(database=self.config.database.name) as session:
                            self._scoped_projections.close(session)
                    except WorkspaceBusy:
                        raise
                    except Exception:
                        self._driver.close()
                        self._driver = None
                        self._scoped_projections = None
                        raise
                    self._scoped_projections = None
                self._driver.close()
                self._driver = None

    def _discard_projections(self, snapshot_ids) -> None:
        """Best effort: release GDS memory of deleted snapshots; generation keys prevent reuse anyway."""
        with self._projection_lock:
            cache = self._scoped_projections
        if cache is None or not snapshot_ids:
            return
        try:
            with self._get_driver().session(database=self.config.database.name) as session:
                cache.discard(session, snapshot_ids)
        except Exception:
            pass

    def _get_scoped_projections(self):
        with self._projection_lock:
            if self._scoped_projections is None:
                from .retrieval.scoped_projection import ScopedProjectionCache
                self._scoped_projections = ScopedProjectionCache(self.config.versioning.projection_cache_size)
            return self._scoped_projections

    def ingest_document(self, *, document_id: str, version: str, chunks: list[str], source: dict | None = None, extractor=None, embedder=None, extraction_identity: str | None = None):
        """Prepare an immutable document version without activating it."""
        from .versioning.ingestion import ingest_document
        return ingest_document(self, document_id=document_id, version=version, chunks=chunks, source=source, extractor=extractor, embedder=embedder, extraction_identity=extraction_identity)

    def activate_document(self, document_id: str, version: str, *, expected_current: str | None):
        from .versioning.store import require_versioning
        from .versioning.views import activate_document
        require_versioning(self.config)
        self.setup()
        return activate_document(self._driver, self.config, document_id, version, expected_current=expected_current)

    def snapshot(self):
        from .versioning.store import require_versioning
        from .versioning.views import resolve_view
        require_versioning(self.config)
        self.setup()
        return resolve_view(self._driver, self.config).snapshot

    def document_manifest_id(self, *, document_id: str, version: str, chunks: list[str], source: dict | None = None) -> str:
        """Compute the default ingestion manifest without database/model/network access."""
        from .versioning.ingestion import prepare_document_input
        return prepare_document_input(self.config, document_id=document_id, version=version, chunks=chunks, source=source)[-1]

    def list_documents(self, *, limit: int = 50, offset: int = 0, q: str = ""):
        """Page documents; q is a case-insensitive substring of document ID or title."""
        from .versioning.catalog import list_documents
        return list_documents(self, limit=limit, offset=offset, q=q)

    def update_document(self, document_id: str, *, title=..., description=..., tags=...):
        """Change only the passed display metadata; None or blank clears title/description."""
        from .versioning.lifecycle import update_document
        return update_document(self, document_id, title=title, description=description, tags=tags)

    def deactivate_document(self, document_id: str, *, expected_current: str | None):
        """Remove a document from the current corpus without deleting stored versions."""
        from .versioning.lifecycle import deactivate_document
        return deactivate_document(self, document_id, expected_current=expected_current)

    def delete_document_version(self, document_id: str, version: str):
        """Delete a non-current version, its unshared artifacts and every snapshot selecting it."""
        from .versioning.lifecycle import delete_document_version
        return delete_document_version(self, document_id, version)

    def delete_document(self, document_id: str, *, expected_current: str | None):
        """Clear the current pointer, then delete every version of the document."""
        from .versioning.lifecycle import delete_document
        return delete_document(self, document_id, expected_current=expected_current)

    def list_document_versions(self, document_id: str, *, limit: int = 50, offset: int = 0):
        from .versioning.catalog import list_document_versions
        return list_document_versions(self, document_id, limit=limit, offset=offset)

    def get_document_version(self, document_id: str, version: str):
        from .versioning.catalog import get_document_version
        return get_document_version(self, document_id, version)

    def list_snapshots(self, *, limit: int = 50, offset: int = 0):
        from .versioning.catalog import list_snapshots
        return list_snapshots(self, limit=limit, offset=offset)

    def graph_statistics(self, *, snapshot_id: str | None = None) -> dict:
        """Count distinct artifacts and their occurrences in the selected corpus."""
        from .versioning.exploration import graph_statistics
        return graph_statistics(self, snapshot_id)

    def explore_graph(
        self, *, snapshot_id: str | None = None, q: str = "", entity_type: str = "",
        name: str = "", kind: str = "", relation: str = "", limit: int = 20, offset: int = 0,
    ) -> dict:
        """Search mentioned entities and show up to 40 incident assertion sources."""
        from .versioning.exploration import explore_graph
        return explore_graph(self, snapshot_id, q, entity_type, name, kind, relation, limit, offset)

    def graph_overview(self, *, snapshot_id: str | None = None, limit: int = 10) -> dict:
        """Rank connected, cross-document and isolated entities of the selected corpus."""
        from .versioning.exploration import graph_overview
        return graph_overview(self, snapshot_id, limit)

    def graph_subgraph(
        self, *, snapshot_id: str | None = None, name: str = "", kind: str = "",
        entity_type: str = "", relation: str = "", limit: int = 80,
    ) -> dict:
        """Return a bounded node-link view: top entities, or one entity and its neighbours."""
        from .versioning.exploration import graph_subgraph
        return graph_subgraph(self, snapshot_id, name, kind, entity_type, relation, limit)

    def inspect_document(self, document_id: str, version: str, *, limit: int = 20, offset: int = 0) -> dict:
        """Page through original input occurrences and stored facts of a ready version."""
        from .versioning.exploration import inspect_document
        return inspect_document(self, document_id, version, limit, offset)

    def create_question_set(self, id: str, *, questions, options=None, name: str | None = None):
        from .questions.store import create_question_set
        return create_question_set(self, id, questions=questions, options=options, name=name)

    def get_question_set(self, id: str, *, revision: int | None = None):
        from .questions.store import get_question_set
        return get_question_set(self, id, revision=revision)

    def replace_question_set(self, id: str, *, questions, expected_revision: int, options=None, name: str | None = None):
        from .questions.store import replace_question_set
        return replace_question_set(self, id, questions=questions, expected_revision=expected_revision, options=options, name=name)

    def list_question_sets(self, *, limit: int = 100, offset: int = 0):
        from .questions.store import list_question_sets
        return list_question_sets(self, limit=limit, offset=offset)

    def __enter__(self) -> Engine:
        return self

    def impact_report(self, *, question_set_id: str, before_snapshot: str, after_snapshot: str, question_set_revision: int | None = None, on_created=None):
        """Rerun a named question revision against two immutable snapshots."""
        from .impact.runner import run_impact_report
        return run_impact_report(self, question_set_id=question_set_id, before_snapshot=before_snapshot, after_snapshot=after_snapshot, question_set_revision=question_set_revision, on_created=on_created)

    def get_report(self, report_id: str):
        from .impact.store import get_report
        return get_report(self, report_id)

    def list_reports(self, *, question_set_id: str | None = None, limit: int = 100, offset: int = 0):
        from .impact.store import list_reports
        return list_reports(self, question_set_id=question_set_id, limit=limit, offset=offset)

    def __exit__(self, *_exc: object) -> None:
        self.close()

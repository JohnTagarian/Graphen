"""Blocking document ingestion with resumable extraction and immutable publication."""
from pydantic import TypeAdapter
from ..database import _wait_indexes
from ..ingestion.embedding import SentenceTransformerEmbedder
from ..ingestion.extract import build_extractor
from ..ingestion.identity import normalize_text
from ..ingestion.models import ExtractionDocument, ItemOutcome, ItemStatus, IngestionStage, FailureKind, ValidatedExtraction
from ..ingestion.store import load_checkpoint
from ..ingestion.validate import validate_extraction
from .artifacts import prepare_artifact, write_artifact
from .errors import LeaseLost
from .identity import artifact_identity, canonical_json, identity, manifest_identity, normalize_json
from .locks import publication_lease
from .models import Identifier, DocumentVersionRecord, VersionIngestionReport
from .store import require_versioning, reserve_version, save_version, attach_occurrence


def prepare_document_input(config, *, document_id, version, chunks, source=None, custom_extractor=False, extraction_identity=None):
    """Validate immutable inputs and compute identity without any external effects."""
    require_versioning(config)
    document_id = TypeAdapter(Identifier).validate_python(document_id)
    version = TypeAdapter(Identifier).validate_python(version)
    if not isinstance(chunks, list) or not chunks or any(not isinstance(t, str) or not t.strip() for t in chunks):
        raise ValueError("chunks must be a nonempty list of nonempty strings")
    texts = [normalize_text(t) for t in chunks]
    if source is not None and not isinstance(source, dict):
        raise ValueError("source must be a JSON mapping")
    source = normalize_json({} if source is None else source)
    if custom_extractor:
        extraction_identity = TypeAdapter(Identifier).validate_python(extraction_identity)
    else:
        extraction_identity = {"pipeline": 1, "llm": config.llm.model_dump(mode="json") if config.llm else None}
    fingerprint = identity("pipeline", extraction_identity)
    manifest = identity("manifest", [manifest_identity(document_id, version, texts, source), fingerprint, config.embedding.fingerprint])
    return document_id, version, texts, source, fingerprint, manifest


def ingest_document(engine, *, document_id, version, chunks, source=None, extractor=None, embedder=None, extraction_identity=None):
    config = engine.config
    document_id, version, texts, source, fingerprint, manifest = prepare_document_input(
        config, document_id=document_id, version=version, chunks=chunks, source=source,
        custom_extractor=extractor is not None, extraction_identity=extraction_identity,
    )
    engine.setup()
    driver = engine._driver
    record = DocumentVersionRecord(document_id=document_id, version=version, manifest_id=manifest, status="ingesting", source=source)
    outcomes = []
    inserted = skipped = 0
    with publication_lease(driver, config) as lease:
        existing = lease.write(lambda tx: reserve_version(tx, record))
        if existing.status == "ready":
            return VersionIngestionReport(version_record=existing, input_count=len(texts), inserted_count=0, skipped_count=len(texts), failed_count=0)
        selected_extractor = extractor or build_extractor(config)
        selected_embedder = embedder or SentenceTransformerEmbedder(config.embedding)
        for index, text in enumerate(texts):
            chunk_id = artifact_identity(text, fingerprint, config.embedding.fingerprint)
            stage, kind = IngestionStage.INPUT, FailureKind.EXTRACTION_FAILED
            try:
                checkpoint = load_checkpoint(driver, config.database.name, chunk_id)
                extraction = ValidatedExtraction.model_validate_json(checkpoint["extraction_json"]) if checkpoint else None
                if checkpoint and checkpoint["status"] == "COMPLETE" and checkpoint["chunk_exists"]:
                    skipped += 1
                    status = ItemStatus.SKIPPED
                else:
                    if extraction is None:
                        document = ExtractionDocument.model_validate(selected_extractor.extract(text))
                        stage, kind = IngestionStage.EXTRACTION, FailureKind.VALIDATION_FAILED
                        extraction = validate_extraction(document, text, chunk_id)
                        lease.write(lambda tx: tx.run(
                            "MERGE (p:IngestionCheckpoint {chunk_id:$id}) SET p.pipeline_fingerprint=$fp,p.status='VALIDATED',p.extraction_json=$json",
                            id=chunk_id, fp=fingerprint, json=extraction.model_dump_json(),
                        ).consume())
                    stage, kind = IngestionStage.CHECKPOINT, FailureKind.EMBEDDING_FAILED
                    artifact = prepare_artifact(text, chunk_id, extraction, selected_embedder, config, fingerprint)
                    stage, kind = IngestionStage.EMBEDDING, FailureKind.STORAGE_FAILED
                    lease.write(lambda tx: write_artifact(tx, artifact))
                    inserted += 1
                    status = ItemStatus.COMPLETE
                lease.write(lambda tx: attach_occurrence(
                    tx, document_id=document_id, version=version, index=index, chunk_id=chunk_id,
                    source_json=canonical_json(source), occurrence_id=identity("occurrence", [document_id, version, index]),
                ))
                outcomes.append(ItemOutcome(input_index=index, chunk_id=chunk_id, status=status, last_completed_stage=IngestionStage.COMPLETE, warnings=extraction.warnings))
            except LeaseLost:
                raise
            except Exception as exc:
                outcomes.append(ItemOutcome(input_index=index, chunk_id=chunk_id, status=ItemStatus.FAILED, last_completed_stage=stage, failure_kind=kind, error=f"{type(exc).__name__}: {exc}"))
        failed = sum(item.status == ItemStatus.FAILED for item in outcomes)
        if not failed:
            with driver.session(database=config.database.name) as session:
                _wait_indexes(session, timeout_seconds=90)
        record = record.model_copy(update={"status": "failed" if failed else "ready", "outcomes": outcomes})
        lease.write(lambda tx: save_version(tx, record))
        if not failed:
            lease.write(lambda tx: tx.run("MATCH (m:SDKMeta {key:'root'}) SET m.corpus_revision=m.corpus_revision+1,m.search_ready=true").consume())
    return VersionIngestionReport(version_record=record, input_count=len(texts), inserted_count=inserted, skipped_count=skipped, failed_count=failed)

"""Canonical JSON identities, independent of ingestion order and wall time."""
import hashlib
import json
import math
import unicodedata


def normalize_json(value):
    if isinstance(value, str):
        return unicodedata.normalize("NFC", value)
    if value is None or isinstance(value, (bool, int)):
        return value
    if isinstance(value, float):
        if not math.isfinite(value):
            raise ValueError("Metadata numbers must be finite")
        return value
    if isinstance(value, list):
        return [normalize_json(item) for item in value]
    if isinstance(value, dict):
        result = {}
        for key, item in value.items():
            if not isinstance(key, str):
                raise ValueError("Metadata keys must be strings")
            key = normalize_json(key)
            if key in result:
                raise ValueError("Metadata keys collide after Unicode normalization")
            result[key] = normalize_json(item)
        return result
    raise ValueError(f"Not a JSON value: {type(value).__name__}")


def canonical_json(value) -> str:
    return json.dumps(normalize_json(value), sort_keys=True, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def identity(kind: str, value) -> str:
    return f"{kind}_" + hashlib.sha256((f"graphen:v3:{kind}:" + canonical_json(value)).encode()).hexdigest()


def manifest_identity(document_id: str, version: str, chunks: list[str], source: dict) -> str:
    return identity("manifest", {"document": document_id, "version": version, "chunks": chunks, "source": source})


def artifact_identity(text: str, pipeline_fingerprint: str, embedding_fingerprint: str) -> str:
    return identity("grc", [text, pipeline_fingerprint, embedding_fingerprint])


def version_identity(document_id: str, version: str) -> str:
    return identity("version", [document_id, version])

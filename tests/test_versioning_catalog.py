import pytest
from graphen_sdk import Engine
from graphen_sdk.config import SDKConfig


def config(tmp_path, **llm_updates):
    return SDKConfig.model_validate({
        "workspace_id": "catalog-test", "database": {"uri": "bolt://127.0.0.1:1", "user": "neo4j", "name": "neo4j"},
        "embedding": {"model": "test/model", "revision": "fixed", "dimension": 2},
        "llm": {"provider": "openrouter", "model": "test/model", "api_key_key": "LLM_API_KEY", "base_url": "https://example.invalid/v1", **llm_updates},
        "versioning": {"enabled": True}, "secrets_file": str(tmp_path / ".env"), "config_path": str(tmp_path / "graphen.yaml"),
    })


def test_manifest_helper_is_pure_and_normalizes_canonical_content(tmp_path):
    engine = Engine(config(tmp_path))
    kwargs = dict(document_id="caf\u00e9", version="v1", chunks=["caf\u00e9"], source={"b": 2, "a": "caf\u00e9"})
    identity = engine.document_manifest_id(**kwargs)
    assert identity == engine.document_manifest_id(document_id="cafe\u0301", version="v1", chunks=["cafe\u0301"], source={"a": "cafe\u0301", "b": 2})
    assert engine._driver is None
    assert engine.document_manifest_id(**{**kwargs, "source": {"a": "different"}}) != identity


def test_manifest_identity_changes_for_model_but_not_key_contents(tmp_path):
    cfg = config(tmp_path)
    payload = dict(document_id="hr", version="v1", chunks=["Annual leave is 10 days."])
    cfg.secrets_file.write_text("LLM_API_KEY=first\n")
    first = Engine(cfg).document_manifest_id(**payload)
    cfg.secrets_file.write_text("LLM_API_KEY=second\n")
    assert Engine(cfg).document_manifest_id(**payload) == first
    assert Engine(config(tmp_path, model="different")).document_manifest_id(**payload) != first


@pytest.mark.parametrize("changes", [{"chunks": []}, {"chunks": [" "]}, {"document_id": ""}, {"source": []}])
def test_manifest_rejects_invalid_input_without_database(tmp_path, changes):
    engine = Engine(config(tmp_path))
    with pytest.raises((ValueError, TypeError)):
        engine.document_manifest_id(**{**dict(document_id="hr", version="v1", chunks=["text"]), **changes})
    assert engine._driver is None


@pytest.mark.parametrize("limit,offset", [(0, 0), (1001, 0), (True, 0), (1, -1), (1, True)])
def test_catalog_rejects_bad_pagination_before_database(tmp_path, limit, offset):
    engine = Engine(config(tmp_path))
    with pytest.raises(ValueError):
        engine.list_documents(limit=limit, offset=offset)
    assert engine._driver is None

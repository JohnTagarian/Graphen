import pytest
from graphen_sdk import Engine
from graphen_sdk.versioning.errors import VersioningRequired
from test_query import make_config


def test_legacy_query_defaults_and_errors_remain():
    with Engine(make_config()) as engine:
        with pytest.raises(VersioningRequired):
            engine.query("question", versions={"policy": "v1"})
        assert engine._driver is None


def test_versioned_workspace_rejects_anonymous_ingestion_before_db():
    config = make_config()
    config = config.model_copy(update={"versioning": config.versioning.model_copy(update={"enabled": True})})
    with Engine(config) as engine:
        with pytest.raises(ValueError, match="ingest_document"):
            engine.ingest(["text"])
        assert engine._driver is None


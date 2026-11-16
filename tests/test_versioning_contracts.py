"""Versioned workspace contracts: stable provenance and explicit capability."""
import json
import pytest
import yaml

from graphen_sdk.cli import init_workspace
from test_query import make_config


def test_legacy_config_defaults_to_disabled():
    assert make_config().versioning.enabled is False


def test_new_cli_workspace_enables_versioning(tmp_path):
    path = init_workspace(tmp_path / "knowledge")
    assert yaml.safe_load((path / "graphen.yaml").read_text())["versioning"]["enabled"] is True


def test_manifest_normalization_and_order():
    from graphen_sdk.versioning.identity import manifest_identity
    first = manifest_identity("policy", "v1", ["café", "next"], {"uri": "café.txt"})
    assert first == manifest_identity("policy", "v1", ["cafe\u0301", "next"], {"uri": "cafe\u0301.txt"})
    assert first != manifest_identity("policy", "v1", ["next", "café"], {"uri": "café.txt"})
    assert first != manifest_identity("policy", "v1", ["café", "next"], {"uri": "other.txt"})
    with pytest.raises(ValueError):
        manifest_identity("policy", "v1", ["text"], {"é": 1, "e\u0301": 2})
    with pytest.raises(ValueError):
        manifest_identity("policy", "v1", ["text"], {"x": float("nan")})


def test_artifact_identity_changes_with_pipeline():
    from graphen_sdk.versioning.identity import artifact_identity
    assert artifact_identity("text", "extractor-v1", "embed-v1") != artifact_identity("text", "extractor-v2", "embed-v1")
    assert artifact_identity("text", "extractor-v1", "embed-v1") != artifact_identity("text", "extractor-v1", "embed-v2")


def test_version_models_reject_blank_identifiers():
    from graphen_sdk.versioning.models import EvidenceSource
    with pytest.raises(ValueError):
        EvidenceSource(occurrence_id="one", document_id=" ", version="v1", input_index=0, source={})


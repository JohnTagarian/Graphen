import pytest
from test_query import make_config


def test_snapshot_and_overrides_are_mutually_exclusive():
    from graphen_sdk.versioning.views import resolve_view
    with pytest.raises(ValueError):
        resolve_view(None, make_config(), snapshot_id="one", versions={"a": "v1"})

"""Projection ownership and pinning protect in-flight historical queries."""
from contextlib import ExitStack
import pytest
from graphen_sdk.versioning.models import CorpusSnapshot, CorpusView
from graphen_sdk.versioning.errors import WorkspaceBusy


def view(name):
    return CorpusView(snapshot=CorpusSnapshot(snapshot_id=name), embedding_fingerprint="embed")


def test_projection_eviction_never_drops_pinned_view(monkeypatch):
    from graphen_sdk.retrieval import scoped_projection as module
    dropped = []
    monkeypatch.setattr(module, "create_projection", lambda session, name, view: {"name": name})
    monkeypatch.setattr(module, "drop_projection", lambda session, name: dropped.append(name))
    monkeypatch.setattr(module, "projection_exists", lambda session, name: True)
    cache = module.ScopedProjectionCache(max_views=1)
    with cache.use(None, view("old")) as old:
        with pytest.raises(WorkspaceBusy):
            with cache.use(None, view("new")):
                pytest.fail("evicted a pinned view")
        assert dropped == []
    with cache.use(None, view("new")) as new:
        assert dropped == [old["name"]]
        assert new["name"] != old["name"]
    other = module.ScopedProjectionCache(max_views=1)
    with other.use(None, view("new")) as independent:
        assert independent["name"] != new["name"]
    cache.close(None)
    assert independent["name"] not in dropped


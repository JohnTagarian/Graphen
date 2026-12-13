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
    monkeypatch.setattr(module, "snapshot_generation", lambda session, snapshot_id: None)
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


def test_failed_eviction_keeps_owned_projection_recoverable(monkeypatch):
    from graphen_sdk.retrieval import scoped_projection as module
    catalog = set()
    failures = [True]
    def create(session, name, selected):
        if name in catalog:
            raise RuntimeError("Projection already exists")
        catalog.add(name)
        return {"name": name}
    def drop(session, name):
        if failures and failures.pop():
            raise RuntimeError("Temporary backend failure")
        catalog.discard(name)
    monkeypatch.setattr(module, "create_projection", create)
    monkeypatch.setattr(module, "drop_projection", drop)
    monkeypatch.setattr(module, "projection_exists", lambda session, name: name in catalog)
    monkeypatch.setattr(module, "snapshot_generation", lambda session, snapshot_id: None)
    cache = module.ScopedProjectionCache(max_views=1)
    with cache.use(None, view("old")) as original:
        pass
    with pytest.raises(RuntimeError, match="Temporary backend failure"):
        with cache.use(None, view("new")):
            pytest.fail("Eviction unexpectedly succeeded")
    with cache.use(None, view("old")) as recovered:
        assert recovered == original
    with cache.use(None, view("new")):
        assert len(catalog) == 1
    cache.close(None)
    assert catalog == set()



def test_recreated_snapshot_generation_and_discard_retire_projections(monkeypatch):
    from graphen_sdk.retrieval import scoped_projection as module
    dropped, generation = [], ["first"]
    monkeypatch.setattr(module, "create_projection", lambda session, name, view: {"name": name})
    monkeypatch.setattr(module, "drop_projection", lambda session, name: dropped.append(name))
    monkeypatch.setattr(module, "projection_exists", lambda session, name: True)
    monkeypatch.setattr(module, "snapshot_generation", lambda session, snapshot_id: generation[0])
    cache = module.ScopedProjectionCache(max_views=3)
    with cache.use(None, view("deleted")) as old:
        generation[0] = "recreated"
        with cache.use(None, view("deleted")) as new:
            assert new["name"] != old["name"]
        cache.discard(None, ["deleted"])
        assert dropped == [new["name"]] and not cache._entries
    # The pinned projection is dropped as soon as its last query releases it.
    assert dropped == [new["name"], old["name"]]
    with cache.use(None, view("kept")):
        pass
    cache.discard(None, ["unrelated"])
    assert len(cache._entries) == 1

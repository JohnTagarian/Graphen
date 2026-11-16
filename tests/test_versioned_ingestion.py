"""Publication fences reject writers which outlive their ownership."""
import pytest


def test_expired_writer_cannot_mark_ready():
    from graphen_sdk.versioning.locks import Lease
    from graphen_sdk.versioning.errors import LeaseLost

    class Row:
        def single(self):
            return None  # database rejected the stale fencing token

        def consume(self):
            return None
    class Tx:
        def run(self, *_args, **_kwargs):
            return Row()
    lease = Lease(None, None, "stale", 1)
    with pytest.raises(LeaseLost):
        lease.assert_owned(Tx())

"""Deterministic guard-lock interleavings against the test-owned database."""
from concurrent.futures import ThreadPoolExecutor
from threading import Event
from time import monotonic, sleep
import pytest
from graphen_sdk import LeaseLost
from graphen_sdk.versioning.locks import publication_lease


def wait_for_blocked_transaction(driver):
    deadline = monotonic() + 10
    while monotonic() < deadline:
        with driver.session() as session:
            rows = session.run("SHOW TRANSACTIONS YIELD status RETURN status")
            if any("Blocked" in row["status"] for row in rows):
                return
        sleep(0.02)
    raise AssertionError("Competing operation never waited for the guard lock")


def test_expiry_is_checked_after_waiting_for_guard(neo4j_workspace):
    ws = neo4j_workspace
    with publication_lease(ws.driver, ws.config) as lease:
        with ws.driver.session() as blocker, ThreadPoolExecutor(max_workers=1) as pool:
            tx = blocker.begin_transaction()
            expiry = tx.run("MATCH (l:PublicationLease {key:'corpus'}) SET l.guard=l.guard+1,"
                            "l.expires_at=datetime.realtime()+duration({seconds:2}) RETURN l.expires_at AS expiry").single()["expiry"]
            started = Event()
            def publish():
                with ws.driver.session() as session:
                    with session.begin_transaction() as publication:
                        start = publication.run("RETURN datetime() AS now").single()["now"]
                        started.set()
                        assert start < expiry, "Fixture must start before expiry"
                        lease.assert_owned(publication)
                        publication.run("CREATE (:ExpiredPublication)").consume()
                        publication.commit()
            future = pool.submit(publish)
            try:
                assert started.wait(5)
                wait_for_blocked_transaction(ws.driver)
                with ws.driver.session() as clock:
                    deadline = monotonic() + 5
                    while clock.run("RETURN datetime.realtime() >= $expiry AS expired", expiry=expiry).single()["expired"] is False:
                        assert monotonic() < deadline
                        sleep(0.02)
                tx.commit()
                with pytest.raises(LeaseLost):
                    future.result(timeout=10)
            finally:
                tx.close()
        with ws.driver.session() as session:
            assert session.run("MATCH (n:ExpiredPublication) RETURN count(n) AS n").single()["n"] == 0


def test_old_release_cannot_clear_successor_after_lock_wait(neo4j_workspace):
    ws = neo4j_workspace
    context = publication_lease(ws.driver, ws.config)
    old = context.__enter__()
    with ws.driver.session() as successor, ThreadPoolExecutor(max_workers=1) as pool:
        tx = successor.begin_transaction()
        fence = tx.run("MATCH (l:PublicationLease {key:'corpus'}) SET l.guard=l.guard+1,"
                       "l.owner='successor',l.fence=l.fence+1,"
                       "l.expires_at=datetime.realtime()+duration({seconds:120}) RETURN l.fence AS fence").single()["fence"]
        assert fence > old.fence
        future = pool.submit(context.__exit__, None, None, None)
        try:
            wait_for_blocked_transaction(ws.driver)
            tx.commit()
            future.result(timeout=10)
        finally:
            tx.close()
    with ws.driver.session() as session:
        row = session.run("MATCH (l:PublicationLease {key:'corpus'}) RETURN l.owner AS owner,l.fence AS fence").single()
        assert row["owner"] == "successor"
        assert row["fence"] == fence

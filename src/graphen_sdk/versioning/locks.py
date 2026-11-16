"""Fenced, renewable publication ownership; no transaction spans an LLM call."""
from contextlib import contextmanager
from dataclasses import dataclass, field
from threading import Event, Thread
import uuid
from .errors import LeaseLost, WorkspaceBusy


def _lock_existing(tx):
    # Complete lock acquisition before reading ownership or the realtime clock.
    tx.run(
        "MATCH (l:PublicationLease {key:'corpus'}) "
        "SET l.guard=coalesce(l.guard,0)+1 RETURN l.guard"
    ).consume()


@dataclass
class Lease:
    driver: object
    config: object
    owner: str
    fence: int
    lost: bool = field(default=False, init=False)

    def assert_owned(self, tx) -> None:
        if self.lost:
            raise LeaseLost("Publication ownership was lost")
        _lock_existing(tx)
        row = tx.run(
            "MATCH (l:PublicationLease {key:'corpus'}) "
            "WHERE l.owner=$owner AND l.fence=$fence AND l.expires_at > datetime.realtime() "
            "RETURN l.fence AS fence", owner=self.owner, fence=self.fence,
        ).single()
        if row is None:
            raise LeaseLost("Publication lease expired or was replaced")

    def write(self, operation):
        def guarded(tx):
            self.assert_owned(tx)
            return operation(tx)
        with self.driver.session(database=self.config.database.name) as session:
            return session.execute_write(guarded)


@contextmanager
def publication_lease(driver, config):
    owner = uuid.uuid4().hex
    def acquire(tx):
        tx.run(
            "MERGE (l:PublicationLease {key:'corpus'}) "
            "ON CREATE SET l.fence=0, l.guard=0 "
            "SET l.guard=l.guard+1 RETURN l.guard"
        ).consume()
        row = tx.run(
            "MATCH (l:PublicationLease {key:'corpus'}) "
            "WHERE l.owner IS NULL OR l.expires_at <= datetime.realtime() "
            "SET l.owner=$owner,l.fence=l.fence+1,l.expires_at=datetime.realtime()+duration({seconds:120}) "
            "RETURN l.fence AS fence", owner=owner,
        ).single()
        if row is None:
            raise WorkspaceBusy("Another ingestion owns this workspace")
        return int(row["fence"])
    with driver.session(database=config.database.name) as session:
        lease = Lease(driver, config, owner, session.execute_write(acquire))
    stop = Event()
    def renew():
        while not stop.wait(30):
            try:
                lease.write(lambda tx: tx.run(
                    "MATCH (l:PublicationLease {key:'corpus'}) SET l.expires_at=datetime.realtime()+duration({seconds:120})"
                ).consume())
            except Exception:
                lease.lost = True
                return
    thread = Thread(target=renew, name="graphen-publication-lease", daemon=True)
    thread.start()
    try:
        yield lease
    finally:
        stop.set()
        thread.join(timeout=5)
        def release(tx):
            _lock_existing(tx)
            tx.run(
                "MATCH (l:PublicationLease {key:'corpus'}) WHERE l.owner=$owner AND l.fence=$fence "
                "SET l.owner=null,l.expires_at=null", owner=owner, fence=lease.fence,
            ).consume()
        with driver.session(database=config.database.name) as session:
            session.execute_write(release)

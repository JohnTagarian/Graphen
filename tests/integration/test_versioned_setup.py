from dataclasses import replace
import pytest
from graphen_sdk.database import setup_database, IncompatibleDatabase


def test_versioned_setup_is_idempotent(neo4j_workspace):
    ws = neo4j_workspace
    assert ws.engine.setup().schema_version == 3
    assert ws.engine.setup().schema_version == 3


def test_schema_mode_mismatch_writes_nothing(neo4j_workspace):
    ws = neo4j_workspace
    with ws.driver.session() as session:
        session.run("MATCH (m:SDKMeta {key:'root'}) SET m.schema_version=2").consume()
        before = [dict(r) for r in session.run("SHOW CONSTRAINTS")]
    with pytest.raises(IncompatibleDatabase):
        setup_database(ws.config, ws.driver)
    with ws.driver.session() as session:
        assert session.run("MATCH (m:SDKMeta {key:'root'}) RETURN m.schema_version AS v").single()["v"] == 2
        assert [dict(r) for r in session.run("SHOW CONSTRAINTS")] == before

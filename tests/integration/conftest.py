"""Own disposable Docker resources; never connect to the user's databases."""
from dataclasses import dataclass
from pathlib import Path
import socket
import subprocess

import pytest
import yaml
from neo4j import GraphDatabase

from graphen_sdk import Engine
from graphen_sdk.cli import init_workspace, db_up, _compose
from graphen_sdk.config import SDKConfig


def pytest_addoption(parser):
    parser.addoption("--run-neo4j", action="store_true", help="Run disposable Neo4j integration tests")


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


@dataclass
class Workspace:
    config: SDKConfig
    driver: object
    engine: Engine
    path: Path


@pytest.fixture(scope="session")
def neo4j_service(request, tmp_path_factory):
    if not request.config.getoption("--run-neo4j", default=False):
        pytest.skip("requires --run-neo4j (disposable Docker workspace)")
    path = tmp_path_factory.mktemp("graphen-v3")
    http, bolt = free_port(), free_port()
    while bolt == http:
        bolt = free_port()
    init_workspace(path, http_port=http, bolt_port=bolt)
    config_path = path / "graphen.yaml"
    raw = yaml.safe_load(config_path.read_text())
    raw["versioning"] = {"enabled": True}
    raw["embedding"] = {"model": "test/model", "revision": "fixed", "dimension": 2}
    config_path.write_text(yaml.safe_dump(raw))
    config = SDKConfig.from_file(config_path)
    try:
        db_up(path)
        driver = GraphDatabase.driver(config.database.uri, auth=(config.database.user, config.database_password()))
        yield path, config, driver
        driver.close()
    finally:
        subprocess.run(_compose(config) + ["down", "-v", "--remove-orphans"], cwd=path, capture_output=True, check=True)


@pytest.fixture
def neo4j_workspace(neo4j_service):
    path, config, driver = neo4j_service
    # This driver was created above for our randomly named disposable workspace only.
    with driver.session(database=config.database.name) as session:
        session.run("MATCH (n) DETACH DELETE n").consume()
    engine = Engine(config)
    engine.setup()
    yield Workspace(config, driver, engine, path)
    engine.close()


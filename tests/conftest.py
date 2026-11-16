"""Register integration opt-in before pytest parses root-suite arguments."""


def pytest_addoption(parser):
    parser.addoption("--run-neo4j", action="store_true", help="Run disposable Neo4j integration tests")

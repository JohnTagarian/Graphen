import pytest
from graphen_sdk import Engine
from test_query import make_config


def test_report_rejects_legacy_before_database():
    from graphen_sdk import VersioningRequired
    with Engine(make_config()) as engine:
        with pytest.raises(VersioningRequired):
            engine.impact_report(question_set_id="hr", before_snapshot="a", after_snapshot="b")
        assert engine._driver is None

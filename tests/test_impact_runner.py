import pytest
from graphen_sdk import Engine
from test_query import make_config


def test_report_rejects_legacy_before_database():
    from graphen_sdk import VersioningRequired
    with Engine(make_config()) as engine:
        with pytest.raises(VersioningRequired):
            engine.impact_report(question_set_id="hr", before_snapshot="a", after_snapshot="b")
        assert engine._driver is None


def test_observer_contract_is_public_and_optional():
    import inspect
    import graphen_sdk
    assert inspect.signature(Engine.impact_report).parameters['on_created'].default is None
    error = graphen_sdk.ReportObserverError('report-1', 'observer unavailable')
    assert error.report_id == 'report-1'

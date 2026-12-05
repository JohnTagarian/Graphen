import json
import stat
import pytest
from graphen_studio.bootstrap import bootstrap
from graphen_studio.storage import StudioStore
from graphen_studio.models import StudioError


def test_bootstrap_twice_preserves_id_password_and_data(tmp_path):
    first=bootstrap(tmp_path)
    password=(tmp_path/'private/database-password').read_bytes()
    (tmp_path/'sentinel').write_text('retain')
    second=bootstrap(tmp_path)
    assert first==second
    assert (tmp_path/'private/database-password').read_bytes()==password
    assert (tmp_path/'sentinel').read_text()=='retain'
    assert stat.S_IMODE((tmp_path/'private/database-password').stat().st_mode)==0o600


def test_interrupted_init_reuses_existing_identity(tmp_path):
    first=bootstrap(tmp_path)
    password=(tmp_path/'private/database-password').read_bytes()
    (tmp_path/'private/bootstrap-complete').unlink()
    assert bootstrap(tmp_path).workspace_id==first.workspace_id
    assert (tmp_path/'private/database-password').read_bytes()==password


def test_missing_identity_over_existing_installation_fails_closed(tmp_path):
    bootstrap(tmp_path)
    (tmp_path/'private/identity.json').unlink()
    with pytest.raises(StudioError): bootstrap(tmp_path)

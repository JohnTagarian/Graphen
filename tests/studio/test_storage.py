import sqlite3
import pytest
from graphen_studio.storage import StudioStore
from graphen_studio.models import StudioError


def test_storage_durability_and_immutable_safe_files(tmp_path):
    store = StudioStore(tmp_path)
    with store.connect() as db:
        assert db.execute('PRAGMA journal_mode').fetchone()[0] == 'wal'
        assert db.execute('PRAGMA foreign_keys').fetchone()[0] == 1
        assert db.execute('PRAGMA synchronous').fetchone()[0] == 2
        assert db.execute('PRAGMA busy_timeout').fetchone()[0] == 5000
    store.files.write('results/one.json', b'{"ok":true}')
    assert StudioStore(tmp_path).files.read('results/one.json') == b'{"ok":true}'
    with pytest.raises(StudioError): store.files.write('results/one.json', b'changed')
    with pytest.raises(StudioError): store.files.read('../outside')
    (tmp_path / 'link').symlink_to(tmp_path.parent)
    with pytest.raises(StudioError): store.files.write('link/escape', b'bad')


def test_unknown_schema_never_resets_data(tmp_path):
    StudioStore(tmp_path)
    with sqlite3.connect(tmp_path / 'studio.sqlite3') as db:
        db.execute('PRAGMA user_version=999')
    with pytest.raises(StudioError, match='schema'): StudioStore(tmp_path)
    with sqlite3.connect(tmp_path / 'studio.sqlite3') as db:
        assert db.execute('PRAGMA user_version').fetchone()[0] == 999


def test_import_binding_is_immutable_and_generation_is_audit_only(tmp_path):
    from graphen_studio.models import ConfigGeneration, Upload, PreparedManifest, ImportBinding
    store=StudioStore(tmp_path)
    store.insert_record('config_generations','g1',ConfigGeneration(id='g1',config_relative_path='generations/g1/graphen.yaml',public_settings={}))
    store.insert_record('uploads','u1',Upload(id='u1',original_name='a.txt',size=1,sha256='abc',relative_path='uploads/u1/original'))
    store.insert_record('prepared_manifests','m1',PreparedManifest(manifest_id='m1',upload_id='u1',parser_version='v1',chunker_version='v1',config={},normalized_pages_path='prepared/m1/pages.json',chunks_path='prepared/m1/chunks.json',chunk_count=1),extra={'upload_id':'u1'})
    binding=ImportBinding(document_id='doc',version='v1',prepared_manifest_id='m1',expected_sdk_manifest_id='sdk1',initial_generation='g1',source={})
    assert store.reserve_import(binding)==binding
    rotated=binding.model_copy(update={'initial_generation':'g2'})
    assert store.reserve_import(rotated)==binding
    with pytest.raises(StudioError): store.reserve_import(binding.model_copy(update={'expected_sdk_manifest_id':'sdk2'}))

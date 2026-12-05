from io import BytesIO
import json
import os
from pathlib import Path
import subprocess
from urllib.parse import urlsplit
import zipfile
from graphen_studio.documents import DocumentService
from graphen_studio.developer import DeveloperService
from graphen_studio.worker import Worker
from .test_studio_version_lifecycle import configured,imported,execute,ModelDoubleAdapter


def test_exported_snapshot_consumed_by_installed_sdk_outside_checkout(neo4j_workspace,tmp_path,monkeypatch,consumer_python):
    ws=neo4j_workspace;store,generation=configured(ws,tmp_path/'studio',monkeypatch)
    worker=Worker(store,ModelDoubleAdapter);documents=DocumentService(store)
    try:
        imported(documents,generation,'v1');assert execute(worker,store).state=='completed'
        ws.engine.activate_document('pump','v1',expected_current=None);snapshot=ws.engine.snapshot().snapshot_id
        imported(documents,generation,'v2',b'P7 uses steel.');assert execute(worker,store).state=='completed'
        ws.engine.activate_document('pump','v2',expected_current='v1')
        service=DeveloperService(store);bundle=service.export_config(generation.id,urlsplit(ws.config.database.uri).port,snapshot)
        output=tmp_path/'consumer';output.mkdir()
        with zipfile.ZipFile(BytesIO(bundle)) as archive:archive.extractall(output)
        (output/'graphen.env').write_bytes(service.export_database_secret())
        script=output/'consume.py'
        script.write_text('''from types import SimpleNamespace
from unittest.mock import patch
import json,graphen_sdk
from query_example import query
with patch('graphen_sdk.engine.Engine._get_query_encoder',lambda self:SimpleNamespace(encode=lambda text:[1.0,0.0])):
    result=query('ceramic')
print(json.dumps({'sdk':graphen_sdk.__file__,'snapshot':result.snapshot_id,'texts':[c.text for c in result.chunks]}))
''')
        env=os.environ.copy();env.pop('PYTHONPATH',None)
        result=subprocess.run([str(consumer_python),str(script)],cwd=output,env=env,text=True,capture_output=True,check=True)
        observed=json.loads(result.stdout.splitlines()[-1])
        assert observed['snapshot']==snapshot and observed['texts']==['P7 uses ceramic.']
        assert '/app/src/' not in observed['sdk'] and 'site-packages' in observed['sdk']
        assert ws.engine.snapshot().versions=={'pump':'v2'}
    finally:
        if worker.adapter:worker.adapter.close()

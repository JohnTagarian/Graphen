"""Owned Compose smoke acceptance; never prints generated credentials."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import time
from urllib.request import urlopen

ROOT=Path(__file__).resolve().parents[2]
PROJECT='graphen-studio-sprint02-acceptance'
COMPOSE=['docker','compose','-p',PROJECT,'-f','studio.compose.yaml','-f','.scratch/acceptance.override.yaml']
ENV={**os.environ,'GRAPHEN_STUDIO_PORT':'18300','GRAPHEN_STUDIO_BOLT_PORT':'18687'}

def run(args): return subprocess.check_output(COMPOSE+args,cwd=ROOT,env=ENV,text=True,stderr=subprocess.STDOUT)

def identity():
    value=run(['exec','-T','studio','python','-c',"from pathlib import Path;import hashlib,json;from graphen_studio.storage import StudioStore;s=StudioStore(Path('/data')); print(json.dumps({'workspace':s.installation().workspace_id,'password_hash':hashlib.sha256(s.files.read('private/database-password')).hexdigest()}))"])
    return json.loads(value)

def ready():
    deadline=time.monotonic()+30
    while time.monotonic()<deadline:
        try:
            with urlopen('http://127.0.0.1:18300/',timeout=2) as r:
                assert r.status==200 and b'Graphen Studio' in r.read()
            return
        except OSError: time.sleep(.3)
    raise AssertionError('Studio shell unavailable')

ready();first=identity()
for _ in range(2):
    run(['restart','studio','neo4j']);ready();assert identity()==first
print('PASS: installed shell reachable; two restarts preserve workspace and database credential; no host package install.')
print(run(['ps','--format','json']))

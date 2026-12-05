"""Seeded test-only query/evidence browser acceptance; no production test mode."""
from io import BytesIO
import os
from graphen_studio.storage import StudioStore
from graphen_studio.models import ConfigGeneration
from graphen_studio.documents import DocumentService
from graphen_studio.worker import Worker
from graphen_studio.api.app import create_app
from serve_sdk_fixture import initialize,ModelDoubleAdapter
from test_document_preparation import pdf
from uuid import uuid4


def seed(root):
    store=StudioStore(root)
    if (root/'fixture-snapshots.json').exists():return
    generation=store.installation().active_generation
    documents=DocumentService(store);worker=Worker(store,ModelDoubleAdapter)
    try:
        for version,pages in [('v1',['P7 uses ceramic.',None]),('v2',[None,'P7 uses steel.'])]:
            upload=documents.upload(BytesIO(pdf(pages)),f'pump-{version}.pdf');manifest=documents.prepare(upload.id)
            documents.submit_import(dict(manifest_id=manifest.manifest_id,document_id='pump',version=version,config_generation=generation,acknowledged_warning_ids=[w['id'] for w in manifest.warnings]),str(uuid4()))
            job=store.jobs.claim_next();worker.execute(job);assert store.jobs.get(job.id).state=='completed'
        adapter=worker.adapter_for(generation)
        before=adapter.activate(document_id='pump',version='v1',expected_current=None)
        after=adapter.activate(document_id='pump',version='v2',expected_current='v1')
        adapter.activate(document_id='pump',version='v1',expected_current='v2')
        store.files.write_json('fixture-snapshots.json',dict(empty=before.before_snapshot_id,v1=before.after_snapshot_id,v2=after.after_snapshot_id))
    finally:
        if worker.adapter:worker.adapter.close()


if __name__=='__main__':
    import uvicorn
    root=initialize();seed(root)
    uvicorn.run(create_app(root,adapter_factory=ModelDoubleAdapter),host='127.0.0.1',port=18301,access_log=False)

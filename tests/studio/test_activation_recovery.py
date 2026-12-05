from graphen_sdk.versioning.models import DocumentSummary
from graphen_studio.models import Job
from graphen_studio.sdk_adapter import SDKAdapter


class PagedCatalog:
    """Catalog double ordered by document_id, honouring limit/offset like the SDK."""
    def __init__(self,docs):
        self.docs=sorted(docs,key=lambda d:d.document_id);self.calls=[]

    def list_documents(self,*,limit=50,offset=0):
        self.calls.append((limit,offset))
        return self.docs[offset:offset+limit]


def adapter_with(docs):
    adapter=object.__new__(SDKAdapter)
    adapter.engine=PagedCatalog(docs)
    return adapter


def activation_job(document_id):
    return Job(id='job-1',kind='activate',state='interrupted',stage='activating',config_generation=None,
               created_at='2026-12-06T00:00:00Z',payload={'document_id':document_id,'version':'v2','expected_current':'v1'})


def test_activation_recovery_reports_current_version_beyond_first_page():
    docs=[DocumentSummary(document_id=f'doc-{i:05d}',current_version='v1') for i in range(1500)]
    docs[1200]=DocumentSummary(document_id='doc-01200',current_version='v2')
    observation=adapter_with(docs).reconcile(activation_job('doc-01200'))
    assert observation.domain_state=='current_observed'
    assert 'Current version is v2.' in observation.message
    assert observation.can_confirm_domain_success is False


def test_activation_recovery_stops_paging_after_short_page_when_document_missing():
    adapter=adapter_with([DocumentSummary(document_id=f'doc-{i:05d}',current_version='v1') for i in range(1500)])
    observation=adapter.reconcile(activation_job('doc-99999'))
    assert 'Current version is None.' in observation.message
    assert adapter.engine.calls==[(1000,0),(1000,1000)]

"""Studio uses the public SDK boundary; no Cypher outside the SDK."""
from graphen_sdk import Engine
from graphen_sdk.ingestion.embedding import SentenceTransformerEmbedder
from .models import StudioError


class SDKAdapter:
    def __init__(self,config):
        self.config=config
        self.engine=Engine(config)

    def validate_embedding(self):
        vectors=SentenceTransformerEmbedder(self.config.embedding).embed(['Embedding capability check.'])
        if len(vectors)!=1 or len(vectors[0])!=self.config.embedding.dimension:
            raise StudioError('EMBEDDING_MISMATCH','Loaded model dimension differs from settings',409)

    def provider_test(self):
        from langchain_openai import ChatOpenAI
        config=self.config
        if config.llm is None: raise StudioError('PROVIDER_NOT_CONFIGURED','Configure a provider before testing',409)
        client=ChatOpenAI(model=config.llm.model,api_key=config.llm_api_key(),base_url=config.llm.base_url,
                          temperature=0,max_tokens=8,max_retries=0,timeout=30)
        client.invoke([('human','Reply with OK.')])

    def setup(self):
        self.engine.setup()
        return dict(database='ready',plugins='ready',indexes='ready')

    def close(self): self.engine.close()


    def ingest(self,payload): return self.engine.ingest_document(**payload)

    def activate(self,*,document_id,version,expected_current):
        return self.engine.activate_document(document_id,version,expected_current=expected_current)

    def capture_snapshot(self):return self.engine.snapshot()

    def update_document(self,*,document_id,**fields):return self.engine.update_document(document_id,**fields)

    def deactivate(self,*,document_id,expected_current):
        return self.engine.deactivate_document(document_id,expected_current=expected_current)

    def delete(self,*,document_id,version,expected_current=None):
        if version is not None:return self.engine.delete_document_version(document_id,version)
        return self.engine.delete_document(document_id,expected_current=expected_current)

    def query(self,question,*,tool,output,top_k,snapshot_id):
        return self.engine.query(question,tool=tool,agent='none',output=output,top_k=top_k,snapshot_id=snapshot_id)

    def catalog(self,operation,**params):
        allowed={'graph_statistics','explore_graph','graph_overview','graph_subgraph','inspect_document','list_documents','list_document_versions','get_document_version','list_snapshots','list_question_sets','get_question_set','list_reports','get_report'}
        if operation not in allowed:raise ValueError('Unsupported catalog operation')
        return getattr(self.engine,operation)(**params)

    def write_question_set(self,*,operation,id,name,questions,options,expected_revision=None):
        if operation=='create':return self.engine.create_question_set(id,name=name,questions=questions,options=options)
        if operation=='replace':
            from graphen_sdk import QueryOptions
            previous=self.engine.get_question_set(id,revision=expected_revision)
            if previous.options.agent!='none':raise StudioError('UNSUPPORTED_OPTIONS','External Agent options are read-only in Studio',409)
            updated=QueryOptions.model_validate(options).model_copy(update={'retrieval':previous.options.retrieval})
            return self.engine.replace_question_set(id,name=name,questions=questions,options=updated,expected_revision=expected_revision)
        raise ValueError('Unsupported question-set write')

    def report(self,*,question_set_id,question_set_revision,before_snapshot,after_snapshot,on_created):
        return self.engine.impact_report(question_set_id=question_set_id,question_set_revision=question_set_revision,before_snapshot=before_snapshot,after_snapshot=after_snapshot,on_created=on_created)

    def reconcile(self,job):
        from graphen_sdk import VersionNotFound
        from .models import RecoveryObservation
        if job.kind=='ingest':
            try:record=self.engine.get_document_version(job.payload['document_id'],job.payload['version'])
            except VersionNotFound:
                return RecoveryObservation(domain_state='missing',retry_action='submit_new_job',message='No matching SDK version is stored; explicit retry is available.')
            matching=record.manifest_id==job.payload['expected_sdk_manifest_id']
            if not matching:return RecoveryObservation(domain_state='conflict',message='Stored SDK manifest differs; use a new version. No work was replayed.')
            return RecoveryObservation(domain_state=record.status,can_confirm_domain_success=record.status=='ready',retry_action=None if record.status=='ready' else 'retry_after_lease_release',message='Observed exact SDK manifest. Original Studio execution remains interrupted; no work was replayed.')
        if job.kind=='report' and job.report_id:
            report=self.engine.get_report(job.report_id)
            return RecoveryObservation(domain_state=report.state,message='Stored report has '+str(len(report.items))+' committed items. Interrupted job remains interrupted; no resume or replay occurred.')
        if job.kind=='activate':
            current=self._current_version(job.payload['document_id'])
            return RecoveryObservation(domain_state='current_observed',message='Current version is '+str(current)+'. This observation does not prove the interrupted activation succeeded; refresh and confirm a new activation explicitly.')
        if job.kind=='deactivate':
            current=self._current_version(job.payload['document_id'])
            return RecoveryObservation(domain_state='current_observed',message='Current version is '+str(current)+'. This observation does not prove the interrupted deactivation succeeded; refresh and confirm explicitly. Nothing was replayed.')
        if job.kind=='document_update':
            document=self._document(job.payload['document_id'])
            if document is None:return RecoveryObservation(domain_state='missing',message='The document no longer exists. Nothing was replayed.')
            from graphen_sdk.versioning.lifecycle import document_metadata
            wanted={k:(v if k!='tags' else v or []) for k,v in document_metadata(**{k:v for k,v in job.payload.items() if k!='document_id'}).items()}
            applied=all(getattr(document,k)==v for k,v in wanted.items())
            return RecoveryObservation(domain_state='metadata_matches' if applied else 'metadata_differs',retry_action=None if applied else 'submit_new_job',
                                       message=('Stored metadata matches the request' if applied else 'Stored metadata differs from the request')+'; this does not prove which job wrote it. Nothing was replayed.')
        if job.kind=='delete':
            document_id,version=job.payload['document_id'],job.payload.get('version')
            try:
                if version is not None:self.engine.get_document_version(document_id,version)
                else:self.engine.list_document_versions(document_id,limit=1)
            except VersionNotFound:
                return RecoveryObservation(domain_state='deleted',message='The target no longer exists in the corpus. Studio bindings or snapshot labels may remain; nothing was replayed.')
            current=self._current_version(document_id)
            return RecoveryObservation(domain_state='present',retry_action='submit_new_job',message='The target still exists and may be partially deleted. Current version is '+str(current)+'; submit a new deletion with this expected current to finish. Nothing was replayed.')
        return RecoveryObservation(domain_state='unknown',retry_action='submit_new_job',message='Interrupted outcome is unknown. Explicit retry creates new work; nothing was replayed.')

    def _document(self,document_id,page=1000):
        # The SDK catalog is ordered by document_id; page until found or exhausted.
        offset=0
        while True:
            docs=self.engine.list_documents(limit=page,offset=offset)
            match=next((d for d in docs if d.document_id==document_id),None)
            if match is not None or len(docs)<page:return match
            offset+=page

    def _current_version(self,document_id):
        document=self._document(document_id)
        return document.current_version if document else None


def default_adapter(config): return SDKAdapter(config)

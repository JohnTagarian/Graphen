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

    def query(self,question,*,tool,output,top_k,snapshot_id):
        return self.engine.query(question,tool=tool,agent='none',output=output,top_k=top_k,snapshot_id=snapshot_id)

    def catalog(self,operation,**params):
        allowed={'list_documents','list_document_versions','get_document_version','list_snapshots','list_question_sets','get_question_set','list_reports','get_report'}
        if operation not in allowed:raise ValueError('Unsupported catalog operation')
        return getattr(self.engine,operation)(**params)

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
        if job.kind=='activate':
            docs=self.engine.list_documents(limit=1000)
            current=next((d.current_version for d in docs if d.document_id==job.payload['document_id']),None)
            return RecoveryObservation(domain_state='current_observed',message='Current version is '+str(current)+'. This observation does not prove the interrupted activation succeeded; refresh and confirm a new activation explicitly.')
        return RecoveryObservation(domain_state='unknown',retry_action='submit_new_job',message='Interrupted outcome is unknown. Explicit retry creates new work; nothing was replayed.')


def default_adapter(config): return SDKAdapter(config)

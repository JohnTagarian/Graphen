"""Saved snapshot-pinned executions and exact occurrence-to-file mapping."""
import time
from uuid import uuid4
from .documents import DocumentService
from .models import QueryExecution,ResultRef,EvidenceView,StudioError


class QueryService:
    def __init__(self,store,adapter):self.store,self.adapter=store,adapter

    def execute(self,job):
        self.store.jobs.set_stage(job.id,'resolving snapshot and querying')
        start=time.monotonic_ns()
        payload=job.payload
        snapshot_id=payload.get('snapshot_id')
        if snapshot_id is None:snapshot_id=self.adapter.capture_snapshot().snapshot_id
        result=self.adapter.query(payload['question'],tool=payload['tool'],output=payload['output'],top_k=payload['top_k'],snapshot_id=snapshot_id)
        if result.snapshot_id!=snapshot_id:raise StudioError('SNAPSHOT_MISMATCH','SDK result does not match the requested snapshot; no answer was saved',503)
        elapsed=max(0,(time.monotonic_ns()-start)//1_000_000)
        run=QueryExecution(id=str(uuid4()),job_id=job.id,config_generation=job.config_generation,snapshot_id=snapshot_id,elapsed_ms=elapsed,result=result.model_dump(mode='json'))
        relative=f'results/{job.id}.json'
        self.store.files.write_json(relative,run.model_dump(mode='json'))
        with self.store.transaction() as db:
            db.execute('INSERT INTO query_runs(id,job_id,config_generation,snapshot_id,elapsed_ms,result_relative_path,created_at) VALUES(?,?,?,?,?,?,?)',
                       (run.id,run.job_id,run.config_generation,run.snapshot_id,run.elapsed_ms,relative,run.created_at))
            self.store.jobs.finish(job.id,ResultRef(kind='query',id=run.id),'completed',db=db)
        return run

    def get_run(self,run_id):
        with self.store.connect() as db:
            row=db.execute('SELECT result_relative_path FROM query_runs WHERE id=?',(run_id,)).fetchone()
        if row is None:raise StudioError('NOT_FOUND','Saved query not found',404)
        return QueryExecution.model_validate(self.store.files.read_json(row[0]))

    def delete_run(self,run_id):
        """Remove a saved result from history; its job record stays in Activity."""
        with self.store.transaction() as db:
            row=db.execute('SELECT result_relative_path FROM query_runs WHERE id=?',(run_id,)).fetchone()
            if row is None:raise StudioError('NOT_FOUND','Saved query not found',404)
            db.execute('DELETE FROM query_runs WHERE id=?',(run_id,))
        self.store.files.remove(row[0])

    def list_runs(self,*,limit=50,offset=0):
        if type(limit)is not int or not 1<=limit<=100 or type(offset)is not int or offset<0:raise StudioError('INVALID_PAGE','Invalid history pagination',422)
        with self.store.connect() as db:
            ids=[r[0] for r in db.execute('SELECT id FROM query_runs ORDER BY created_at DESC,id ASC LIMIT ? OFFSET ?',(limit,offset))]
        return [self.get_run(run_id) for run_id in ids]

    def resolve_source(self,run_id,chunk_id,occurrence_id):
        run=self.get_run(run_id)
        chunk=next((c for c in run.result['chunks'] if c['chunk_id']==chunk_id),None)
        if chunk is None:raise StudioError('NOT_FOUND','Chunk is not in this saved result',404)
        source=next((s for s in chunk['sources'] if s['occurrence_id']==occurrence_id),None)
        if source is None:raise StudioError('NOT_FOUND','Occurrence is not in this saved chunk',404)
        view=EvidenceView(text=chunk['text'],source=source)
        data=source.get('source',{})
        manifest_id=data.get('prepared_manifest_id')
        if not isinstance(manifest_id,str) or not manifest_id:return view
        documents=DocumentService(self.store)
        try:
            binding=self.store.import_binding(source['document_id'],source['version'])
            if binding.prepared_manifest_id!=manifest_id or binding.source!=data:return view
            manifest=documents.get_manifest(manifest_id);upload=documents.get_upload(manifest.upload_id)
            if data.get('studio_upload_id')!=upload.id or data.get('file_sha256')!=upload.sha256 or data.get('original_name')!=upload.original_name:return view
            index=source['input_index']
            if not 0<=index<manifest.chunk_count:return view
            saved=documents.list_chunks(manifest_id,limit=1,offset=index)
            if not saved or saved[0].input_index!=index or saved[0].text!=chunk['text']:return view
            item=saved[0]
            return view.model_copy(update=dict(upload_id=upload.id,page_number=item.page_number,source_start=item.source_start,source_end=item.source_end))
        except StudioError as exc:
            if exc.status==404:return view
            raise

    def job_handler(self,job,adapter):
        run=QueryService(self.store,adapter).execute(job)
        from .models import OperationOutcome
        return OperationOutcome(result_ref=ResultRef(kind='query',id=run.id))

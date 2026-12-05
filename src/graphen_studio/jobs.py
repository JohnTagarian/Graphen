"""Atomic idempotency, generation barriers and exclusive serial FIFO."""
import hashlib
import json
from uuid import UUID, uuid4
from .models import Job, JobRef, ResultRef, StudioError, utcnow
from .storage import canonical


class JobService:
    def __init__(self,store): self.store=store

    def enqueue(self,kind,request,generation,idempotency_key,retry_of=None,*,reservation=None,generation_is_derived=False,validate_new=None):
        try: key=str(UUID(idempotency_key))
        except (ValueError,TypeError,AttributeError) as exc:
            raise StudioError('IDEMPOTENCY_REQUIRED','A UUID Idempotency-Key is required') from exc
        payload=canonical(dict(kind=kind,request=request,generation=generation,retry_of=retry_of))
        digest=hashlib.sha256(payload.encode()).hexdigest()
        with self.store.transaction() as db:
            previous=db.execute('SELECT id,canonical_request_hash,state,config_generation FROM jobs WHERE idempotency_key=?',(key,)).fetchone()
            if previous:
                if generation_is_derived:
                    digest=hashlib.sha256(canonical(dict(kind=kind,request=request,generation=previous['config_generation'],retry_of=retry_of)).encode()).hexdigest()
                if previous['canonical_request_hash']!=digest: raise StudioError('IDEMPOTENCY_CONFLICT','Key already used for different input',409)
                return self._ref(previous['id'],previous['state'])
            installation=self.store.installation(db)
            pending=db.execute("SELECT count(*) FROM jobs WHERE state IN ('queued','running')").fetchone()[0]
            if kind in ('setup','provider_test'):
                if pending: raise StudioError('WORKSPACE_BUSY','Wait for queued and running jobs before settings operations',409)
                self.store.record('config_generations',generation,db=db)
            elif kind!='prepare':
                if not installation or installation.setup_state!='ready' or not installation.active_generation:
                    raise StudioError('WORKSPACE_NOT_CONFIGURED','Initialize the workspace first',409)
                if db.execute("SELECT 1 FROM jobs WHERE kind='setup' AND state IN ('queued','running')").fetchone():
                    raise StudioError('SETUP_IN_PROGRESS','Settings initialization is pending',409)
                if generation!=installation.active_generation: raise StudioError('GENERATION_CONFLICT','Refresh active settings',409)
            elif generation is not None: raise StudioError('INVALID_GENERATION','Preparation does not use a settings generation',422)
            if db.execute("SELECT count(*) FROM jobs WHERE state='queued'").fetchone()[0]>=20:
                raise StudioError('QUEUE_FULL','Twenty jobs are already queued',429,retryable=True)
            if retry_of and not db.execute("SELECT 1 FROM jobs WHERE id=? AND state IN ('failed','interrupted')",(retry_of,)).fetchone():
                raise StudioError('INVALID_RETRY','Retry must reference a failed or interrupted job',409)
            if validate_new is not None:validate_new()
            if reservation is not None: reservation(db)
            job_id=str(uuid4())
            db.execute('INSERT INTO jobs(id,kind,state,stage,config_generation,idempotency_key,canonical_request_hash,payload_json,retry_of,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)',
                       (job_id,kind,'queued','queued',generation,key,digest,canonical(request),retry_of,utcnow()))
        return self._ref(job_id,'queued')

    @staticmethod
    def _ref(job_id,state): return JobRef(job_id=job_id,state=state,poll_url=f'/api/v1/jobs/{job_id}')


class JobRepository:
    def __init__(self,store): self.store=store

    @staticmethod
    def _decode(row):
        data=dict(row)
        for key in ('enqueue_seq','idempotency_key','canonical_request_hash'): data.pop(key)
        for old,new in [('payload_json','payload'),('result_ref_json','result_ref'),('error_json','error')]:
            value=data.pop(old); data[new]=json.loads(value) if value is not None else None
        return Job.model_validate(data)

    def get(self,job_id,db=None):
        if db is None:
            with self.store.connect() as connection: return self.get(job_id,connection)
        row=db.execute('SELECT * FROM jobs WHERE id=?',(job_id,)).fetchone()
        if row is None: raise StudioError('NOT_FOUND','Job not found',404)
        return self._decode(row)

    def list(self,limit=50,offset=0):
        with self.store.connect() as db:
            return [self._decode(r) for r in db.execute('SELECT * FROM jobs ORDER BY created_at DESC,id ASC LIMIT ? OFFSET ?',(limit,offset))]

    def count_pending(self):
        with self.store.connect() as db: return db.execute("SELECT count(*) FROM jobs WHERE state IN ('queued','running')").fetchone()[0]

    def claim_next(self):
        with self.store.transaction() as db:
            if db.execute("SELECT 1 FROM jobs WHERE state='running'").fetchone(): return None
            row=db.execute("SELECT id FROM jobs WHERE state='queued' ORDER BY enqueue_seq LIMIT 1").fetchone()
            if row is None: return None
            db.execute("UPDATE jobs SET state='running',stage='starting',started_at=? WHERE id=? AND state='queued'",(utcnow(),row['id']))
            return self.get(row['id'],db)

    def set_stage(self,job_id,stage):
        with self.store.transaction() as db:
            if db.execute("UPDATE jobs SET stage=? WHERE id=? AND state='running'",(stage,job_id)).rowcount!=1:
                raise StudioError('JOB_STATE','Job is not running',409)

    def link_report(self,job_id,report_id):
        with self.store.transaction() as db:
            if db.execute("UPDATE jobs SET report_id=? WHERE id=? AND state='running' AND report_id IS NULL",(report_id,job_id)).rowcount!=1:
                raise StudioError('JOB_STATE','Cannot link report to this job',409)

    def finish(self,job_id,result_ref,state,error=None,db=None):
        if state not in ('completed','failed'): raise ValueError('invalid terminal state')
        if db is None:
            with self.store.transaction() as connection: return self.finish(job_id,result_ref,state,error,connection)
        ref=canonical(result_ref.model_dump()) if result_ref else None
        if db.execute("UPDATE jobs SET state=?,stage=?,result_ref_json=?,error_json=?,finished_at=? WHERE id=? AND state='running'",
                      (state,state,ref,canonical(error) if error else None,utcnow(),job_id)).rowcount!=1:
            raise StudioError('JOB_STATE','Terminal jobs are immutable',409)

    def interrupt_pending(self):
        with self.store.transaction() as db:
            return db.execute("UPDATE jobs SET state='interrupted',stage='interrupted',finished_at=? WHERE state IN ('queued','running')",(utcnow(),)).rowcount

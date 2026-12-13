"""One supervised spawned process. Never replay jobs after process death."""
import fcntl
import multiprocessing
import os
from pathlib import Path
import threading
from .configuration import ConfigurationService
from .models import OperationOutcome,RecoveryObservation,ResultRef,StudioError
from .storage import StudioStore
from .sdk_adapter import default_adapter


CORPUS_EDITS=('document_update','deactivate','delete')


class Worker:
    def __init__(self,store,adapter_factory=default_adapter):
        self.store,self.adapter_factory=store,adapter_factory
        self.configuration=ConfigurationService(store)
        from .documents import DocumentService
        from .queries import QueryService
        from .reports import ReportService
        self.handlers={'setup':self.setup,'provider_test':self.provider_test,'prepare':DocumentService(store).prepare_job,'ingest':DocumentService(store).ingest_job,'activate':self.activate,'capture_snapshot':self.capture_snapshot,'query':QueryService(store,None).job_handler,'question_set_write':ReportService(store,None).write_handler,'report':ReportService(store,None).job_handler,
                     'document_update':self.document_update,'deactivate':self.deactivate,'delete':self.delete}
        self.adapter=None;self.generation=None
        self._stop=threading.Event()

    def register(self,kind,handler): self.handlers[kind]=handler

    def adapter_for(self,generation):
        if generation!=self.generation:
            if self.adapter: self.adapter.close()
            self.adapter=self.adapter_factory(self.configuration.load(generation));self.generation=generation
        return self.adapter

    def execute(self,job):
        try:
            handler=self.handlers.get(job.kind)
            if handler is None: raise StudioError('OPERATION_UNAVAILABLE','This operation is unavailable',409)
            adapter=self.adapter_for(job.config_generation) if job.config_generation else None
            outcome=handler(job,adapter)
            # Feature handlers may commit domain metadata and job together.
            if self.store.jobs.get(job.id).state=='running':
                self.store.jobs.finish(job.id,outcome.result_ref,outcome.state,outcome.error)
            return outcome
        except Exception as exc:
            if job.kind=='setup' and self.store.installation().setup_state=='initializing':
                self.configuration.degraded()
            from graphen_sdk import VersionConflict,VersionIsCurrent,VersionNotReady,VersionNotFound,QuestionSetConflict,QuestionSetNotFound,SnapshotNotFound,WorkspaceBusy
            corpus_edit=job.kind in CORPUS_EDITS
            if isinstance(exc,QuestionSetConflict):exc=StudioError('QUESTION_SET_CONFLICT','Question set revision changed; refresh and confirm an explicit revision',409)
            elif isinstance(exc,(QuestionSetNotFound,SnapshotNotFound)):exc=StudioError('REFERENCE_UNAVAILABLE','Requested question revision or snapshot does not exist',409)
            elif isinstance(exc,VersionIsCurrent):exc=StudioError('VERSION_IS_CURRENT','The current version cannot be deleted; activate another version or deactivate the document first',409)
            elif isinstance(exc,VersionConflict):exc=StudioError('VERSION_CONFLICT','Version or expected current changed; refresh and confirm explicitly',409)
            elif isinstance(exc,WorkspaceBusy):exc=StudioError('WORKSPACE_BUSY','Another ingestion or corpus change owns the workspace; retry after it finishes',409,retryable=True)
            elif corpus_edit and isinstance(exc,VersionNotFound):exc=StudioError('NOT_FOUND','Document or version does not exist',404)
            elif corpus_edit and isinstance(exc,ValueError):exc=StudioError('VALIDATION_ERROR','Invalid document metadata or identifier',422)
            elif isinstance(exc,(VersionNotReady,VersionNotFound)):exc=StudioError('VERSION_UNAVAILABLE','Requested version is missing or not ready',409)
            error=exc if isinstance(exc,StudioError) else StudioError('OPERATION_FAILED','Operation failed; correct settings or inspect domain recovery before explicitly retrying',503,retryable=True)
            if self.store.jobs.get(job.id).state=='running': self.store.jobs.finish(job.id,None,'failed',error.public())
            return OperationOutcome(state='failed',error=error.public())

    def provider_test(self,job,adapter):
        self.store.jobs.set_stage(job.id,'testing provider')
        try: adapter.provider_test()
        except Exception:
            self.configuration.check('provider','error','Provider test failed; check model, endpoint and key')
            self.configuration.check(f'provider-test:{job.config_generation}','error')
            raise
        self.configuration.check('provider','ready','Explicit small provider test succeeded')
        self.configuration.check(f'provider-test:{job.config_generation}','ready')
        return OperationOutcome(result_ref=ResultRef(kind='configuration',id=job.config_generation))

    def setup(self,job,adapter):
        if adapter.config.llm and not self.configuration.provider_passed(job.config_generation):
            raise StudioError('PROVIDER_TEST_REQUIRED','Run and pass the explicit provider test first',409)
        self.store.jobs.set_stage(job.id,'validating embedding')
        self.configuration.check('embedding','checking')
        try: adapter.validate_embedding()
        except Exception:
            self.configuration.check('embedding','error','Embedding could not be loaded or validated');raise
        self.configuration.check('embedding','ready','Model loaded and dimension verified')
        self.configuration.pin_embedding(job.config_generation,adapter.config.embedding.fingerprint)
        self.store.jobs.set_stage(job.id,'initializing SDK')
        self.configuration.check('database','checking')
        try: checks=adapter.setup()
        except Exception:
            self.configuration.check('database','error','SDK capability setup failed; verify database, plugins and indexes');raise
        for name,state in checks.items(): self.configuration.check(name,state)
        self.configuration.promote(job.config_generation)
        return OperationOutcome(result_ref=ResultRef(kind='configuration',id=job.config_generation))

    def activate(self,job,adapter):
        self.store.jobs.set_stage(job.id,'activating explicit version')
        receipt=adapter.activate(**job.payload)
        self.store.files.write_json(f'results/{job.id}.json',receipt.model_dump(mode='json'))
        return OperationOutcome(result_ref=ResultRef(kind='activation',id=job.id))

    def capture_snapshot(self,job,adapter):
        self.store.jobs.set_stage(job.id,'capturing current snapshot')
        snapshot=adapter.capture_snapshot()
        self.store.files.write_json(f'results/{job.id}.json',snapshot.model_dump(mode='json'))
        if job.payload.get('label'):
            from .models import utcnow
            with self.store.transaction() as db:
                db.execute('INSERT INTO snapshot_labels(snapshot_id,label,observed_at) VALUES(?,?,?) ON CONFLICT(snapshot_id) DO NOTHING',(snapshot.snapshot_id,job.payload['label'],utcnow()))
        return OperationOutcome(result_ref=ResultRef(kind='snapshot',id=job.id))

    def document_update(self,job,adapter):
        self.store.jobs.set_stage(job.id,'updating document metadata')
        summary=adapter.update_document(**job.payload)
        self.store.files.write_json(f'results/{job.id}.json',summary.model_dump(mode='json'))
        return OperationOutcome(result_ref=ResultRef(kind='document',id=job.id))

    def deactivate(self,job,adapter):
        self.store.jobs.set_stage(job.id,'removing document from current corpus')
        receipt=adapter.deactivate(**job.payload)
        self.store.files.write_json(f'results/{job.id}.json',receipt.model_dump(mode='json'))
        return OperationOutcome(result_ref=ResultRef(kind='deactivation',id=job.id))

    def delete(self,job,adapter):
        self.store.jobs.set_stage(job.id,'deleting stored versions and unshared facts')
        receipt=adapter.delete(**job.payload)
        self.store.files.write_json(f'results/{job.id}.json',receipt.model_dump(mode='json'))
        ref=ResultRef(kind='deletion',id=job.id)
        # Bindings of deleted versions and labels of removed snapshots go with the job's terminal state.
        with self.store.transaction() as db:
            db.executemany('DELETE FROM imports WHERE document_id=? AND version=?',[(receipt.document_id,v) for v in receipt.versions])
            db.executemany('DELETE FROM snapshot_labels WHERE snapshot_id=?',[(s,) for s in receipt.removed_snapshot_ids])
            self.store.jobs.finish(job.id,ref,'completed',db=db)
        return OperationOutcome(result_ref=ref)

    def reconcile(self,job):
        if job.state!='interrupted': raise StudioError('JOB_STATE','Recovery observation is for interrupted jobs',409)
        if job.kind in ('ingest','activate','report',*CORPUS_EDITS):
            return self.adapter_for(job.config_generation).reconcile(job)
        return RecoveryObservation(domain_state='unknown',retry_action='submit_new_job',message='Previous execution was interrupted. No work was automatically replayed; explicitly inspect or retry.')

    def run_loop(self,stop_event=None):
        event=stop_event or self._stop
        try:
            while not event.is_set():
                job=self.store.jobs.claim_next()
                if job: self.execute(job)
                else: event.wait(.15)
        finally:
            if self.adapter: self.adapter.close()

    def stop(self,grace_seconds=30): self._stop.set()


def child_main(root,adapter_factory,event):
    store=StudioStore(Path(root))
    with (store.root/'.worker.lock').open('a+b') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        Worker(store,adapter_factory).run_loop(event)


class Supervisor:
    def __init__(self,store,adapter_factory=default_adapter):
        self.store,self.factory=store,adapter_factory
        self.context=multiprocessing.get_context('spawn')
        self.process=None;self.event=None;self.lock=None;self.thread=None
        self.closed=threading.Event()
        self.guard=threading.Lock()

    @property
    def alive(self): return self.process is not None and self.process.is_alive()

    def start(self):
        self.lock=(self.store.root/'.api.lock').open('a+b')
        try: fcntl.flock(self.lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError as exc:
            self.lock.close();self.lock=None
            raise StudioError('INSTALLATION_BUSY','Another Studio process owns this installation',409) from exc
        try:
            self._prove_worker_stopped()
            self.store.jobs.interrupt_pending()
            self._spawn()
            self.thread=threading.Thread(target=self._monitor,daemon=True);self.thread.start()
        except BaseException:
            self.lock.close();self.lock=None;raise

    def _prove_worker_stopped(self):
        with (self.store.root/'.worker.lock').open('a+b') as lock:
            try: fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
            except BlockingIOError as exc:
                raise StudioError('WORKER_STILL_ALIVE','Previous worker has not exited; replacement refused',503) from exc

    def _spawn(self):
        self.event=self.context.Event()
        self.process=self.context.Process(target=child_main,args=(str(self.store.root),self.factory,self.event),daemon=True)
        self.process.start()

    def _monitor(self):
        while not self.closed.wait(.2):
            with self.guard:
                if self.closed.is_set(): return
                if self.process and not self.process.is_alive():
                    self.process.join()
                    try: self._prove_worker_stopped()
                    except StudioError: continue
                    self.store.jobs.interrupt_pending()
                    self._spawn()

    def stop(self,grace_seconds=30):
        self.closed.set()
        if self.thread: self.thread.join(1)
        with self.guard:
            if self.process:
                self.event.set();self.process.join(grace_seconds)
                if self.process.is_alive(): self.process.terminate();self.process.join(5)
                if self.process.is_alive(): self.process.kill();self.process.join()
            self._prove_worker_stopped()
            self.store.jobs.interrupt_pending()
            if self.lock: self.lock.close();self.lock=None

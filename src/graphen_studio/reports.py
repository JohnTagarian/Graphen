"""Pinned question-set writes and durable, independently readable report execution."""
from graphen_sdk import ReportObserverError,ReportPersistenceError,ReportNotFound
from .models import OperationOutcome,ResultRef,StudioError


class ReportService:
    def __init__(self,store,adapter):self.store,self.adapter=store,adapter

    def write_question_set(self,job):
        self.store.jobs.set_stage(job.id,'writing explicit question revision')
        payload=job.payload
        return self.adapter.write_question_set(**payload)

    def write_handler(self,job,adapter):
        record=ReportService(self.store,adapter).write_question_set(job)
        self.store.files.write_json(f'results/{job.id}.json',record.model_dump(mode='json'))
        return OperationOutcome(result_ref=ResultRef(kind='question_set',id=job.id))

    def run_report(self,job):
        payload=job.payload
        revision=self.adapter.catalog('get_question_set',id=payload['question_set_id'],revision=payload['question_set_revision'])
        if len(revision.questions)>100 or any(len(q.text)>20000 for q in revision.questions):
            raise StudioError('REPORT_BUDGET','Studio supports up to 100 questions of 20,000 code points',422)
        if revision.options.agent!='none' or not 1<=revision.options.top_k<=100:
            raise StudioError('UNSUPPORTED_OPTIONS','This question set uses options outside Studio bounds; use the SDK or create a compatible set',409)
        self.store.jobs.set_stage(job.id,'creating pinned impact report')
        def created(report_id):
            self.store.jobs.link_report(job.id,report_id)
            self.store.jobs.set_stage(job.id,'comparing questions; committed results are readable')
        return self.adapter.report(**payload,on_created=created)

    def job_handler(self,job,adapter):
        service=ReportService(self.store,adapter)
        try:report=service.run_report(job)
        except (ReportObserverError,ReportPersistenceError) as exc:
            stored=self.store.jobs.get(job.id)
            confirmed=stored.report_id==exc.report_id or isinstance(exc,ReportObserverError)
            if not confirmed:
                try:adapter.catalog('get_report',report_id=exc.report_id);confirmed=True
                except Exception:pass
            if confirmed and stored.report_id is None:self.store.jobs.link_report(job.id,exc.report_id)
            error=StudioError('REPORT_EXECUTION_FAILED','Report execution stopped. Inspect persisted results; retry creates a new report, never resumes this execution',503,
                              details={} if confirmed else {'unconfirmed_report_id':exc.report_id}).public()
            return OperationOutcome(state='failed',result_ref=ResultRef(kind='report',id=exc.report_id) if confirmed else None,error=error)
        failed=report.state!='complete'
        error=StudioError('REPORT_PARTIAL','Some questions failed. Persisted report remains available; retry creates a new execution',409).public() if failed else None
        return OperationOutcome(state='failed' if failed else 'completed',result_ref=ResultRef(kind='report',id=report.id),error=error)

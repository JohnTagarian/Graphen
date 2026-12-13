from fastapi import APIRouter,Request
from ..schemas import Limit,Offset
router=APIRouter()


@router.get('/jobs')
def jobs(request:Request,limit:Limit=50,offset:Offset=0):
    return dict(items=request.app.state.store.jobs.list(limit,offset),limit=limit,offset=offset)


@router.get('/jobs/{job_id}')
def job(request:Request,job_id:str): return request.app.state.store.jobs.get(job_id)


@router.get('/jobs/{job_id}/recovery')
def recovery(request:Request,job_id:str):
    from ...worker import Worker
    from ...sdk_adapter import default_adapter
    from ...models import StudioError
    slots=request.app.state.catalog.slots
    if not slots.acquire(blocking=False):raise StudioError('CATALOG_BUSY','Recovery readers are busy; try again',503,retryable=True)
    worker=Worker(request.app.state.store,request.app.state.adapter_factory or default_adapter)
    try:return worker.reconcile(request.app.state.store.jobs.get(job_id))
    finally:
        try:
            if worker.adapter:worker.adapter.close()
        finally:slots.release()


@router.get('/jobs/{job_id}/result')
def result(request:Request,job_id:str):
    from ...models import StudioError
    store=request.app.state.store;job=store.jobs.get(job_id)
    if not job.result_ref or job.result_ref.kind not in ('ingestion','activation','snapshot','question_set','document','deactivation','deletion') or job.result_ref.id!=job.id:
        raise StudioError('NOT_FOUND','Saved operation result is unavailable',404)
    return store.files.read_json(f'results/{job.id}.json')


@router.get('/submissions/{idempotency_key}')
def submission(request:Request,idempotency_key:str):
    from uuid import UUID
    from ...models import StudioError
    from ...jobs import JobService
    try:key=str(UUID(idempotency_key))
    except ValueError as exc:raise StudioError('NOT_FOUND','Submission not found',404) from exc
    with request.app.state.store.connect() as db:
        row=db.execute('SELECT id,state FROM jobs WHERE idempotency_key=?',(key,)).fetchone()
    if row is None:raise StudioError('NOT_FOUND','Submission not found',404)
    return JobService._ref(row['id'],row['state'])

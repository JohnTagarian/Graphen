from fastapi import APIRouter,Request,Header,Query
from fastapi.responses import Response
from ..schemas import QueryInput,Limit,Offset
from ...queries import QueryService
from ...jobs import JobService
from ...configuration import ConfigurationService
from ...models import StudioError
router=APIRouter()


@router.post('/queries',status_code=202)
def query(request:Request,body:QueryInput,idempotency_key:str=Header(default='')):
    store=request.app.state.store
    generation=store.installation().active_generation
    def validate_new():
        if not generation:return
        maximum=min(100,ConfigurationService(store).load(generation).retrieval.max_top_k)
        if body.top_k>maximum:raise StudioError('VALIDATION_ERROR','top_k exceeds the configured retrieval budget',422)
    return JobService(store).enqueue('query',body.model_dump(exclude={'retry_of'}),generation,idempotency_key,body.retry_of,generation_is_derived=True,validate_new=validate_new)


@router.get('/queries')
def history(request:Request,limit:Limit=50,offset:Offset=0):
    return dict(items=QueryService(request.app.state.store,None).list_runs(limit=limit,offset=offset),limit=limit,offset=offset)


@router.get('/queries/{run_id}')
def result(request:Request,run_id:str):return QueryService(request.app.state.store,None).get_run(run_id)


@router.delete('/queries/{run_id}',status_code=204)
def delete(request:Request,run_id:str):
    QueryService(request.app.state.store,None).delete_run(run_id)
    return Response(status_code=204)


@router.get('/queries/{run_id}/source')
def source(request:Request,run_id:str,chunk_id:str=Query(...),occurrence_id:str=Query(...)):
    return QueryService(request.app.state.store,None).resolve_source(run_id,chunk_id,occurrence_id)

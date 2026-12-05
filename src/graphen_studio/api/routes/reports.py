from fastapi import APIRouter,Request,Header,Query
from ..schemas import QuestionSetCreate,QuestionSetReplace,ReportInput,Limit,Offset
from ...jobs import JobService
router=APIRouter()


def submit_set(request,body,key,operation):
    store=request.app.state.store
    payload={'operation':operation,**body.model_dump(exclude={'retry_of'})}
    return JobService(store).enqueue('question_set_write',payload,store.installation().active_generation,key,body.retry_of,generation_is_derived=True)


@router.post('/question-sets',status_code=202)
def create(request:Request,body:QuestionSetCreate,idempotency_key:str=Header(default='')):
    return submit_set(request,body,idempotency_key,'create')


@router.put('/question-sets',status_code=202)
def replace(request:Request,body:QuestionSetReplace,idempotency_key:str=Header(default='')):
    return submit_set(request,body,idempotency_key,'replace')


@router.get('/question-sets')
def sets(request:Request,limit:Limit=50,offset:Offset=0):
    return dict(items=request.app.state.catalog.read('list_question_sets',limit=limit,offset=offset),limit=limit,offset=offset)


@router.get('/question-set')
def revision(request:Request,id:str=Query(...,min_length=1),revision:int|None=Query(default=None,ge=1)):
    return request.app.state.catalog.read('get_question_set',id=id,revision=revision)


@router.post('/reports',status_code=202)
def report(request:Request,body:ReportInput,idempotency_key:str=Header(default='')):
    store=request.app.state.store
    return JobService(store).enqueue('report',body.model_dump(exclude={'retry_of'}),store.installation().active_generation,idempotency_key,body.retry_of,generation_is_derived=True)


@router.get('/reports')
def reports(request:Request,question_set_id:str|None=None,limit:Limit=50,offset:Offset=0):
    return dict(items=request.app.state.catalog.read('list_reports',question_set_id=question_set_id,limit=limit,offset=offset),limit=limit,offset=offset)


@router.get('/reports/{report_id}')
def result(request:Request,report_id:str):return request.app.state.catalog.read('get_report',report_id=report_id)

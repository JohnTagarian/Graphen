from fastapi import APIRouter,Request,Header
from ..schemas import CandidateInput,CandidateRef
from ...configuration import ConfigurationService
from ...jobs import JobService
from ...models import ConfigGeneration
router=APIRouter()


@router.post('/settings/candidates',status_code=201)
def candidate(request:Request,body:CandidateInput):
    value=ConfigurationService(request.app.state.store).create_candidate(body.model_dump())
    return {'candidate_id':value.id,**value.public_settings}


@router.get('/settings')
def settings(request:Request):
    store=request.app.state.store
    installation=store.installation()
    if not installation.active_generation:return {'active':None}
    value=store.record('config_generations',installation.active_generation,ConfigGeneration)
    return {'active':{'candidate_id':value.id,**value.public_settings}}


def enqueue(request,body,key,kind):
    return JobService(request.app.state.store).enqueue(kind,body.model_dump(exclude={'retry_of'}),body.candidate_id,key,body.retry_of)


@router.post('/provider-tests',status_code=202)
def provider_test(request:Request,body:CandidateRef,idempotency_key:str=Header(default='')):
    return enqueue(request,body,idempotency_key,'provider_test')


@router.post('/setup',status_code=202)
def setup(request:Request,body:CandidateRef,idempotency_key:str=Header(default='')):
    return enqueue(request,body,idempotency_key,'setup')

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
    def public(value):
        return {'candidate_id':value.id,**value.public_settings,
                'provider_tested':ConfigurationService(store).provider_passed(value.id)}
    active=public(store.record('config_generations',installation.active_generation,ConfigGeneration)) if installation.active_generation else None
    recovery=None
    if active is None:
        from graphen_sdk.config import EmbeddingConfig
        with store.connect() as db:
            for row in db.execute('SELECT record_json FROM config_generations ORDER BY rowid DESC'):
                value=ConfigGeneration.model_validate_json(row[0])
                pin=installation.pinned_embedding_fingerprint
                if pin is None or EmbeddingConfig.model_validate(value.public_settings['embedding']).fingerprint==pin:
                    recovery=public(value);break
    return {'active':active,'recovery_candidate':recovery}


def enqueue(request,body,key,kind):
    return JobService(request.app.state.store).enqueue(kind,body.model_dump(exclude={'retry_of'}),body.candidate_id,key,body.retry_of)


@router.post('/provider-tests',status_code=202)
def provider_test(request:Request,body:CandidateRef,idempotency_key:str=Header(default='')):
    return enqueue(request,body,idempotency_key,'provider_test')


@router.post('/setup',status_code=202)
def setup(request:Request,body:CandidateRef,idempotency_key:str=Header(default='')):
    return enqueue(request,body,idempotency_key,'setup')

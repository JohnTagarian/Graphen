from fastapi import APIRouter,Request,Header,Query
from ..schemas import Limit,Offset,ActivationInput,SnapshotInput
from ...jobs import JobService
from graphen_sdk.versioning.models import Identifier
from pydantic import TypeAdapter,ValidationError
from ...models import StudioError
router=APIRouter()


@router.get('/documents')
def documents(request:Request,limit:Limit=50,offset:Offset=0):
    return dict(items=request.app.state.catalog.read('list_documents',limit=limit,offset=offset),limit=limit,offset=offset)


@router.get('/document-versions')
def versions(request:Request,document_id:Identifier=Query(...),limit:Limit=50,offset:Offset=0):
    try:document_id=TypeAdapter(Identifier).validate_python(document_id)
    except ValidationError as exc:raise StudioError('VALIDATION_ERROR','Document ID must be nonblank',422) from exc
    return dict(items=request.app.state.catalog.read('list_document_versions',document_id=document_id,limit=limit,offset=offset),limit=limit,offset=offset)


@router.get('/snapshots')
def snapshots(request:Request,limit:Limit=50,offset:Offset=0):
    return dict(items=request.app.state.catalog.read('list_snapshots',limit=limit,offset=offset),limit=limit,offset=offset)


def submit(request,kind,body,key):
    store=request.app.state.store
    return JobService(store).enqueue(kind,body.model_dump(exclude={'retry_of'}),store.installation().active_generation,key,body.retry_of,generation_is_derived=True)


@router.post('/activations',status_code=202)
def activation(request:Request,body:ActivationInput,idempotency_key:str=Header(default='')):
    return submit(request,'activate',body,idempotency_key)


@router.post('/snapshots',status_code=202)
def capture(request:Request,body:SnapshotInput,idempotency_key:str=Header(default='')):
    return submit(request,'capture_snapshot',body,idempotency_key)

from typing import Annotated
from fastapi import APIRouter,Request,Header,Query
from ..schemas import Limit,Offset,ActivationInput,SnapshotInput,DocumentMetadataInput,DeactivationInput,DeletionInput,SnapshotLabelInput
from ...jobs import JobService
from graphen_sdk.versioning.models import Identifier
from pydantic import TypeAdapter,ValidationError
from ...models import StudioError,utcnow
router=APIRouter()


def domain_id(value,field='Document ID'):
    try:return TypeAdapter(Identifier).validate_python(value)
    except ValidationError as exc:raise StudioError('VALIDATION_ERROR',f'{field} must be nonblank',422) from exc


@router.get('/documents')
def documents(request:Request,limit:Limit=50,offset:Offset=0,q:str=Query(default='',max_length=200)):
    return dict(items=request.app.state.catalog.read('list_documents',limit=limit,offset=offset,q=q),limit=limit,offset=offset)


@router.get('/document-versions')
def versions(request:Request,document_id:Identifier=Query(...),limit:Limit=50,offset:Offset=0):
    try:document_id=TypeAdapter(Identifier).validate_python(document_id)
    except ValidationError as exc:raise StudioError('VALIDATION_ERROR','Document ID must be nonblank',422) from exc
    return dict(items=request.app.state.catalog.read('list_document_versions',document_id=document_id,limit=limit,offset=offset),limit=limit,offset=offset)


@router.get('/snapshots')
def snapshots(request:Request,limit:Limit=50,offset:Offset=0):
    items=request.app.state.catalog.read('list_snapshots',limit=limit,offset=offset)
    ids=[item['snapshot_id'] for item in items]
    with request.app.state.store.connect() as db:
        labels=dict(db.execute(f"SELECT snapshot_id,label FROM snapshot_labels WHERE snapshot_id IN ({','.join('?'*len(ids))})",ids).fetchall()) if ids else {}
    return dict(items=[{**item,'label':labels.get(item['snapshot_id'])} for item in items],limit=limit,offset=offset)


@router.put('/snapshots/{snapshot_id}/label')
def snapshot_label(request:Request,snapshot_id:str,body:SnapshotLabelInput):
    snapshot_id=domain_id(snapshot_id,'Snapshot ID')
    store=request.app.state.store
    if body.label:
        offset=0
        while True:
            page=request.app.state.catalog.read('list_snapshots',limit=1000,offset=offset)
            if any(s['snapshot_id']==snapshot_id for s in page):break
            if len(page)<1000:raise StudioError('NOT_FOUND','Snapshot not found',404)
            offset+=1000
    with store.transaction() as db:
        if body.label:
            db.execute('INSERT INTO snapshot_labels(snapshot_id,label,observed_at) VALUES(?,?,?) ON CONFLICT(snapshot_id) DO UPDATE SET label=excluded.label,observed_at=excluded.observed_at',(snapshot_id,body.label,utcnow()))
        else:db.execute('DELETE FROM snapshot_labels WHERE snapshot_id=?',(snapshot_id,))
    return dict(snapshot_id=snapshot_id,label=body.label or None)


def submit(request,kind,body,key):
    store=request.app.state.store
    return JobService(store).enqueue(kind,body.model_dump(exclude={'retry_of'}),store.installation().active_generation,key,body.retry_of,generation_is_derived=True)


@router.post('/activations',status_code=202)
def activation(request:Request,body:ActivationInput,idempotency_key:str=Header(default='')):
    return submit(request,'activate',body,idempotency_key)


@router.post('/snapshots',status_code=202)
def capture(request:Request,body:SnapshotInput,idempotency_key:str=Header(default='')):
    return submit(request,'capture_snapshot',body,idempotency_key)


@router.put('/documents/{document_id:path}/metadata',status_code=202)
def metadata(request:Request,document_id:str,body:DocumentMetadataInput,idempotency_key:str=Header(default='')):
    store=request.app.state.store
    payload={'document_id':domain_id(document_id),**body.model_dump(exclude_unset=True,exclude={'retry_of'})}
    return JobService(store).enqueue('document_update',payload,store.installation().active_generation,idempotency_key,body.retry_of,generation_is_derived=True)


@router.post('/deactivations',status_code=202)
def deactivation(request:Request,body:DeactivationInput,idempotency_key:str=Header(default='')):
    return submit(request,'deactivate',body,idempotency_key)


@router.post('/deletions',status_code=202)
def deletion(request:Request,body:DeletionInput,idempotency_key:str=Header(default='')):
    return submit(request,'delete',body,idempotency_key)


@router.get('/graph/statistics')
def statistics(request: Request, snapshot_id: Identifier | None = None):
    return request.app.state.catalog.read('graph_statistics', snapshot_id=snapshot_id)


@router.get('/graph/explore')
def explore(request: Request, snapshot_id: Identifier | None = None,
            q: str = '', entity_type: str = '', name: str = '', kind: str = '',
            relation: str = '', limit: Limit = 20, offset: Offset = 0):
    return request.app.state.catalog.read(
        'explore_graph', snapshot_id=snapshot_id, q=q, entity_type=entity_type,
        name=name, kind=kind, relation=relation, limit=limit, offset=offset,
    )


@router.get('/graph/overview')
def overview(request:Request,snapshot_id:Identifier|None=None,limit:Limit=10):
    return request.app.state.catalog.read('graph_overview',snapshot_id=snapshot_id,limit=limit)


@router.get('/graph/subgraph')
def subgraph(request:Request,snapshot_id:Identifier|None=None,name:str='',kind:str='',entity_type:str='',
             relation:str='',limit:Annotated[int,Query(ge=1,le=150)]=80):
    return request.app.state.catalog.read('graph_subgraph',snapshot_id=snapshot_id,name=name,kind=kind,
                                          entity_type=entity_type,relation=relation,limit=limit)


@router.get('/documents/inspect')
def inspect_document(request: Request, document_id: Identifier, version: Identifier,
                     limit: Limit = 20, offset: Offset = 0):
    return request.app.state.catalog.read(
        'inspect_document', document_id=document_id, version=version, limit=limit, offset=offset,
    )

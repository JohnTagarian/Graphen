from urllib.parse import quote
from fastapi import APIRouter,Request,UploadFile,File,Header
from fastapi.responses import Response
from fastapi.concurrency import run_in_threadpool
from starlette.datastructures import UploadFile as StarletteUploadFile
from starlette.exceptions import HTTPException
from ...models import StudioError
from ...documents import DocumentService
from ...jobs import JobService
from ..schemas import PrepareInput,Limit,Offset
router=APIRouter()


@router.post('/uploads',status_code=201)
async def upload(request:Request):
    try: form=await request.form(max_files=1,max_fields=0)
    except HTTPException as exc:
        if exc.status_code==413:raise StudioError('UPLOAD_TOO_LARGE','Upload exceeds the request budget',413) from exc
        raise StudioError('VALIDATION_ERROR','Upload one file field named file',422) from exc
    try:
        values=list(form.multi_items())
        if len(values)!=1 or values[0][0]!='file' or not isinstance(values[0][1],StarletteUploadFile):
            raise StudioError('VALIDATION_ERROR','Upload one file field named file',422)
        file=values[0][1]
        value=await run_in_threadpool(DocumentService(request.app.state.store).upload,file.file,file.filename or '')
        return dict(upload_id=value.id,name=value.original_name,size=value.size,sha256=value.sha256)
    finally:await form.close()


@router.post('/uploads/{upload_id}/prepare',status_code=202)
def prepare(request:Request,upload_id:str,body:PrepareInput,idempotency_key:str=Header(default='')):
    service=DocumentService(request.app.state.store)
    service.get_upload(upload_id)
    return JobService(service.store).enqueue('prepare',{'upload_id':upload_id,**body.model_dump(exclude={'retry_of'})},None,idempotency_key,body.retry_of)


@router.get('/preparations')
def preparations(request:Request,limit:Limit=50,offset:Offset=0):
    return dict(items=DocumentService(request.app.state.store).list_preparations(limit=limit,offset=offset),limit=limit,offset=offset)


@router.get('/preparations/{manifest_id}')
def preparation(request:Request,manifest_id:str):
    return DocumentService(request.app.state.store).public_manifest(manifest_id)


@router.delete('/preparations/{manifest_id}',status_code=204)
def delete_preparation(request:Request,manifest_id:str):
    DocumentService(request.app.state.store).delete_preparation(manifest_id)
    return Response(status_code=204)


@router.get('/preparations/{manifest_id}/chunks')
def chunks(request:Request,manifest_id:str,limit:Limit=50,offset:Offset=0):
    return dict(items=DocumentService(request.app.state.store).list_chunks(manifest_id,limit=limit,offset=offset),limit=limit,offset=offset)


@router.get('/uploads/{upload_id}/original')
def original(request:Request,upload_id:str):
    service=DocumentService(request.app.state.store);upload=service.get_upload(upload_id)
    return Response(service.store.files.read(upload.relative_path),media_type='application/octet-stream',
                    headers={'Content-Disposition':"attachment; filename*=UTF-8''"+quote(upload.original_name,safe=''),'Cache-Control':'no-store'})


from ..schemas import ImportInput


@router.post('/imports',status_code=202)
def import_document(request:Request,body:ImportInput,idempotency_key:str=Header(default='')):
    return DocumentService(request.app.state.store).submit_import(body.model_dump(),idempotency_key)

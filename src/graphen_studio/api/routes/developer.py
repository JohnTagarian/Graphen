import os
from fastapi import APIRouter,Request,Query
from fastapi.responses import Response
from ...developer import DeveloperService
from ...models import StudioError
router=APIRouter()


@router.get('/developer/config')
def config(request:Request,snapshot_id:str=Query(...,min_length=1)):
    store=request.app.state.store
    installation=store.installation()
    if installation.setup_state!='ready' or not installation.active_generation:
        raise StudioError('WORKSPACE_NOT_CONFIGURED','Initialize the workspace before exporting',409)
    offset=0
    while True:
        snapshots=request.app.state.catalog.read('list_snapshots',limit=1000,offset=offset)
        if any(s['snapshot_id']==snapshot_id for s in snapshots):break
        if len(snapshots)<1000:raise StudioError('NOT_FOUND','Choose a saved snapshot',404)
        offset+=1000
    try:port=int(os.environ.get('GRAPHEN_STUDIO_HOST_BOLT_PORT','17687'))
    except ValueError as exc:raise StudioError('INVALID_PORT','Published Bolt port configuration is invalid',503) from exc
    data=DeveloperService(store).export_config(installation.active_generation,port,snapshot_id)
    return Response(data,media_type='application/zip',headers={'Content-Disposition':'attachment; filename="graphen-sdk-workspace.zip"','Cache-Control':'no-store'})


@router.post('/developer/database-secret')
def database_secret(request:Request):
    data=DeveloperService(request.app.state.store).export_database_secret()
    return Response(data,media_type='application/octet-stream',headers={'Content-Disposition':'attachment; filename="graphen.env"','Cache-Control':'no-store'})

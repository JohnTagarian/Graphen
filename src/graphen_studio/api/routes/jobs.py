from fastapi import APIRouter,Request
from ..schemas import Limit,Offset
router=APIRouter()


@router.get('/jobs')
def jobs(request:Request,limit:Limit=50,offset:Offset=0):
    return dict(items=request.app.state.store.jobs.list(limit,offset),limit=limit,offset=offset)


@router.get('/jobs/{job_id}')
def job(request:Request,job_id:str): return request.app.state.store.jobs.get(job_id)

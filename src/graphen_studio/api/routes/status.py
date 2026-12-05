from fastapi import APIRouter, Request
router=APIRouter()


@router.get('/status')
def status(request:Request):
    store=request.app.state.store
    installation=store.installation()
    with store.connect() as db:
        job=db.execute("SELECT id FROM jobs WHERE state='running'").fetchone()
        import json
        checks=[json.loads(r[0]) for r in db.execute("SELECT record_json FROM checks WHERE name IN ('database','plugins','indexes','embedding','provider') ORDER BY name")]
    known={c['name'] for c in checks}
    checks += [dict(name=name,state='unknown',checked_at=None,message=None) for name in ('database','plugins','indexes','embedding','provider') if name not in known]
    supervisor=getattr(request.app.state,'supervisor',None)
    return dict(workspace_id=installation.workspace_id,name=installation.name,
                setup_state=installation.setup_state,active_generation=installation.active_generation,
                embedding_pinned=installation.pinned_embedding_fingerprint is not None,
                worker_alive=bool(supervisor and supervisor.alive),active_job_id=job[0] if job else None,checks=checks)

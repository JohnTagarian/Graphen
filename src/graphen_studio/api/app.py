from contextlib import asynccontextmanager
import os
from pathlib import Path
from fastapi import FastAPI,Request
from fastapi.responses import FileResponse,JSONResponse
from ..bootstrap import bootstrap
from ..models import StudioError
from ..storage import StudioStore
from .errors import install_errors,error_response
from .security import LocalSecurity
from .routes import status,jobs,settings,documents,catalog,queries,reports,developer


def create_app(root:Path,*,adapter_factory=None)->FastAPI:
    bootstrap(root)
    store=StudioStore(root)
    security=LocalSecurity(store.files.read('private/session-key'),os.environ.get('GRAPHEN_STUDIO_ORIGIN','http://127.0.0.1:17300'))
    @asynccontextmanager
    async def lifespan(app):
        from ..worker import Supervisor
        from ..sdk_adapter import default_adapter
        supervisor=Supervisor(store,adapter_factory or default_adapter)
        supervisor.start();app.state.supervisor=supervisor
        try: yield
        finally: supervisor.stop()
    app=FastAPI(title='Graphen Studio',docs_url=None,redoc_url=None,openapi_url=None,lifespan=lifespan)
    app.state.store=store
    app.state.adapter_factory=adapter_factory
    from ..catalog import CatalogReader
    app.state.catalog=CatalogReader(store,adapter_factory)
    install_errors(app)
    @app.middleware('http')
    async def boundary(request,call_next):
        try:
            security.check(request,bootstrap=request.method=='GET' and (request.url.path=='/api/v1/session' or not request.url.path.startswith('/api/')))
            response=await call_next(request)
            response.headers['Cache-Control']='no-store'
            response.headers['X-Content-Type-Options']='nosniff'
            response.headers['Referrer-Policy']='no-referrer'
            response.headers['Content-Security-Policy']="default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'"
            return response
        except StudioError as exc: return error_response(exc)
    @app.get('/api/v1/session')
    def session(request:Request):
        cookie=request.cookies.get('graphen_session')
        if not security.valid(cookie): cookie=security.new_session()
        response=JSONResponse({'csrf_token':security.csrf(cookie)})
        response.set_cookie('graphen_session',cookie,httponly=True,samesite='strict',path='/')
        return response
    app.include_router(status.router,prefix='/api/v1')
    app.include_router(jobs.router,prefix='/api/v1')
    app.include_router(settings.router,prefix='/api/v1')
    app.include_router(documents.router,prefix='/api/v1')
    app.include_router(catalog.router,prefix='/api/v1')
    app.include_router(queries.router,prefix='/api/v1')
    app.include_router(reports.router,prefix='/api/v1')
    app.include_router(developer.router,prefix='/api/v1')
    @app.api_route('/api/{path:path}',methods=['GET','POST','PUT','PATCH','DELETE','OPTIONS','HEAD'])
    def missing_api(path:str):
        raise StudioError('NOT_FOUND','Resource not found',404)
    @app.get('/{path:path}')
    def static(path:str):
        if path=='api' or path.startswith('api/'): raise StudioError('NOT_FOUND','Resource not found',404)
        web=Path(__file__).parents[1]/'web'
        file=(web/path).resolve()
        if not file.is_relative_to(web.resolve()): raise StudioError('NOT_FOUND','Resource not found',404)
        if not path or not file.is_file(): file=web/'index.html'
        if not file.is_file(): raise StudioError('UI_NOT_BUILT','Build the Studio UI first',503)
        return FileResponse(file)
    from .security import UploadBudgetMiddleware
    app.add_middleware(UploadBudgetMiddleware,root=store.root,security=security)
    return app


def main():
    import uvicorn
    app=create_app(Path(os.environ.get('GRAPHEN_STUDIO_ROOT','/data')))
    uvicorn.run(app,host=os.environ.get('GRAPHEN_STUDIO_BIND_HOST','127.0.0.1'),port=17300,proxy_headers=False,access_log=False)


if __name__=='__main__': main()

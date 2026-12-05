from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException
from ..models import StudioError


def error_response(error):
    return JSONResponse({'error':error.public()},status_code=error.status,headers={'Cache-Control':'no-store'})


def install_errors(app):
    @app.exception_handler(StudioError)
    async def studio_error(request,exc): return error_response(exc)
    @app.exception_handler(RequestValidationError)
    async def invalid(request,exc):
        return error_response(StudioError('VALIDATION_ERROR','Invalid request fields',422,
            details={'fields':[{'location':[str(p) for p in e['loc']], 'type':e['type']} for e in exc.errors()]}))
    @app.exception_handler(HTTPException)
    async def http_error(request,exc):
        return error_response(StudioError('NOT_FOUND' if exc.status_code==404 else 'HTTP_ERROR','Resource not found' if exc.status_code==404 else 'Request rejected',exc.status_code))
    @app.exception_handler(Exception)
    async def unexpected(request,exc):
        return error_response(StudioError('BACKEND_UNAVAILABLE','Operation unavailable; inspect saved job status',503,retryable=True))


def public_result(value):
    """Preserve evidence and state; do not expose stored provider diagnostics."""
    if hasattr(value,'model_dump'):value=value.model_dump(mode='json')
    if isinstance(value,list):return [public_result(item) for item in value]
    if isinstance(value,dict):
        return {key:('Stored execution error; check provider/model and explicitly retry.' if isinstance(item,str) and (key=='error' or key.endswith('_error')) else public_result(item)) for key,item in value.items()}
    return value

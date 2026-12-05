import hashlib
import hmac
import secrets
from urllib.parse import urlsplit
from ..models import StudioError


class LocalSecurity:
    def __init__(self, key: bytes, origin: str):
        self.key,self.origin=key,origin.rstrip('/')
        parsed=urlsplit(self.origin)
        if parsed.scheme!='http' or parsed.hostname not in ('127.0.0.1','localhost','::1') or parsed.username or parsed.password or parsed.path:
            raise ValueError('Studio requires an exact loopback HTTP origin')
        self.host=parsed.netloc

    def sign(self,value): return hmac.new(self.key,value.encode(),hashlib.sha256).hexdigest()

    def new_session(self):
        value=secrets.token_hex(32)
        return value+'.'+self.sign('session:'+value)

    def valid(self,cookie):
        if not cookie or len(cookie)!=129: return False
        value,sep,signature=cookie.partition('.')
        return bool(sep) and hmac.compare_digest(signature,self.sign('session:'+value))

    def csrf(self,cookie): return self.sign('csrf:'+cookie)

    def check(self,request,*,bootstrap=False):
        if request.headers.get('host')!=self.host or request.headers.get('sec-fetch-site') not in (None,'same-origin','none'):
            raise StudioError('ORIGIN_REJECTED','Only the configured local origin is allowed',403)
        origin=request.headers.get('origin')
        if origin is not None and origin!=self.origin:
            raise StudioError('ORIGIN_REJECTED','Only the configured local origin is allowed',403)
        cookie=request.cookies.get('graphen_session')
        if not bootstrap and not self.valid(cookie): raise StudioError('SESSION_REQUIRED','Open the Studio page to start a session',401)
        if request.method not in ('GET','HEAD','OPTIONS'):
            if origin!=self.origin or not cookie or not hmac.compare_digest(request.headers.get('x-csrf-token',''),self.csrf(cookie)):
                raise StudioError('CSRF_REJECTED','Reload Studio and submit from its local page',403)


class UploadBudgetMiddleware:
    """Bound ASGI upload bytes before multipart parsing; spool only on local storage."""
    def __init__(self,app,*,root,security):
        self.app,self.root,self.security=app,root,security

    async def __call__(self,scope,receive,send):
        if scope['type']!='http' or scope['method']!='POST' or scope['path']!='/api/v1/uploads':
            return await self.app(scope,receive,send)
        from starlette.requests import Request
        from tempfile import SpooledTemporaryFile
        from ..documents import MAX_UPLOAD_BYTES
        from .errors import error_response
        try:
            request=Request(scope)
            self.security.check(request)
            budget=MAX_UPLOAD_BYTES+65536
            length=request.headers.get('content-length')
            if length is not None:
                try:size=int(length)
                except ValueError:raise StudioError('MALFORMED_REQUEST','Invalid content length',400)
                if size<0:raise StudioError('MALFORMED_REQUEST','Invalid content length',400)
                if size>budget:raise StudioError('UPLOAD_TOO_LARGE','Upload exceeds the request budget',413)
            with SpooledTemporaryFile(max_size=1024*1024,dir=self.root) as spool:
                received=0
                while True:
                    message=await receive()
                    if message['type']=='http.disconnect':raise StudioError('UPLOAD_INTERRUPTED','Upload was disconnected',400)
                    block=message.get('body',b'');received+=len(block)
                    if received>budget:raise StudioError('UPLOAD_TOO_LARGE','Upload exceeds the request budget',413)
                    spool.write(block)
                    if not message.get('more_body',False):break
                spool.seek(0)
                remaining=received
                delivered=False
                async def replay_receive():
                    nonlocal remaining,delivered
                    if delivered:return await receive()
                    block=spool.read(min(65536,remaining));remaining-=len(block)
                    delivered=remaining==0
                    return {'type':'http.request','body':block,'more_body':remaining>0}
                await self.app(scope,replay_receive,send)
        except StudioError as exc:
            await error_response(exc)(scope,receive,send)

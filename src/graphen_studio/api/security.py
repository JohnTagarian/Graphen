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

import asyncio,sys
from pathlib import Path
import httpx
import pytest
from starlette.requests import Request
sys.path.insert(0,str(Path(__file__).parents[1]))
from proxy_transport import proxy_target,native_method,forward_to_nextjs,nextjs_origin,DEFAULT_NEXTJS_URL

@pytest.mark.parametrize('env,expected', [
    ({},DEFAULT_NEXTJS_URL),
    ({'APP_ENV':'isolated','CONFIRM_ISOLATED_STAGING':'true','APP_ORIGIN':'http://127.0.0.1:5001'},'http://127.0.0.1:5001'),
    ({'APP_ENV':'isolated','CONFIRM_ISOLATED_STAGING':'true','APP_ORIGIN':'http://127.0.0.1:5001/'},DEFAULT_NEXTJS_URL),
    ({'APP_ENV':'isolated','CONFIRM_ISOLATED_STAGING':'true','APP_ORIGIN':'http://localhost:5001'},DEFAULT_NEXTJS_URL),
    ({'APP_ENV':'isolated','CONFIRM_ISOLATED_STAGING':'true','APP_ORIGIN':'https://example.test'},DEFAULT_NEXTJS_URL),
    ({'APP_ENV':'staging','CONFIRM_ISOLATED_STAGING':'true','APP_ORIGIN':'http://127.0.0.1:5001'},DEFAULT_NEXTJS_URL),
    ({'APP_ENV':'isolated','APP_ORIGIN':'http://127.0.0.1:5001'},DEFAULT_NEXTJS_URL),
])
def test_nextjs_origin_uses_only_confirmed_isolated_loopback(env,expected):
    assert nextjs_origin(env)==expected

def test_fixed_loopback_and_native_method_matrix():
    assert str(proxy_target('auth/session',b'x=1&x=2'))==nextjs_origin()+'/api/auth/session?x=1&x=2'
    for bad in ('../auth','auth/../x','auth//me','//outside.test','a\\b','a/%2e%2e',''):
        with pytest.raises(ValueError):proxy_target(bad)
    assert {p:native_method(p) for p in ['/api/classify-job','/api/credits/packages','/api/credits/checkout','/api/credits/checkout/status/session','/api/webhook/stripe']}=={
        '/api/classify-job':'POST','/api/credits/packages':'GET','/api/credits/checkout':'POST','/api/credits/checkout/status/session':'GET','/api/webhook/stripe':'POST'}
    assert native_method('/api/auth/session') is None

class Stream(httpx.AsyncByteStream):
    def __init__(self):self.closed=False
    async def __aiter__(self):yield b'{"error":"denied"}'
    async def aclose(self):self.closed=True

@pytest.mark.parametrize('stream',[False,True])
def test_upstream_denial_and_duplicate_cookies_preserved(stream):
    async def run():
        data=Stream()
        seen=[]
        def handler(request):
            seen.append(request)
            return httpx.Response(403,headers=[('content-type','application/json'),('set-cookie','a=1; HttpOnly'),('set-cookie','b=2; HttpOnly'),('connection','x-hop'),('x-hop','drop')],stream=data)
        def factory(**kw):
            assert kw['trust_env'] is False and kw['follow_redirects'] is False
            return httpx.AsyncClient(transport=httpx.MockTransport(handler),**kw)
        async def receive():return {'type':'http.request','body':b'','more_body':False}
        request=Request({'type':'http','method':'GET','path':'/api/auth/session','headers':[(b'host',b'bad.test'),(b'authorization',b'Bearer fixture'),(b'connection',b'x-internal'),(b'x-internal',b'drop')],'query_string':b'x=1&x=2','scheme':'http','server':('localhost',8001)},receive)
        response=await forward_to_nextjs(request,'auth/session',stream,client_factory=factory)
        body=b''.join([chunk async for chunk in response.body_iterator]) if stream else response.body
        assert response.status_code==403 and body==b'{"error":"denied"}'
        assert [v for k,v in response.raw_headers if k==b'set-cookie']==[b'a=1; HttpOnly',b'b=2; HttpOnly']
        assert not any(k==b'x-hop' for k,v in response.raw_headers)
        assert seen[0].url.host=='127.0.0.1' and seen[0].url.port==int(nextjs_origin().rsplit(':',1)[1])
        assert seen[0].url.query==b'x=1&x=2'
        assert seen[0].headers['authorization']=='Bearer fixture' and 'x-internal' not in seen[0].headers
        assert data.closed
    asyncio.run(run())

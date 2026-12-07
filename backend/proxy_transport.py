"""Fixed-loopback API proxy; preserves upstream authorization and cookie results."""
import re
from urllib.parse import quote
import httpx
from starlette.responses import Response, StreamingResponse

NEXTJS_URL = 'http://127.0.0.1:5000'
_HOP = {b'connection',b'keep-alive',b'proxy-authenticate',b'proxy-authorization',
        b'te',b'trailer',b'transfer-encoding',b'upgrade'}
_NATIVE = {'/api/classify-job':'POST','/api/credits/packages':'GET',
           '/api/credits/checkout':'POST','/api/webhook/stripe':'POST'}

def native_method(path):
    canonical=path.rstrip('/')
    if canonical in _NATIVE:
        return _NATIVE[canonical]
    if re.fullmatch(r'/api/credits/checkout/status/[^/]+',canonical):
        return 'GET'
    return None

def proxy_target(path,query=b''):
    if not isinstance(path,str) or not path or any(x in ('','.','..') for x in path.split('/')) or '\\' in path or re.search(r'[\x00-\x1f\x7f]|%[a-fA-F0-9]{2}',path):
        raise ValueError('Ambiguous proxy path')
    return httpx.URL(NEXTJS_URL+'/api/'+quote(path,safe='/')).copy_with(query=query)

def filtered_headers(raw,extra=()):
    forbidden=_HOP|set(extra)
    for k,v in raw:
        if k.lower()==b'connection':
            forbidden.update(x.strip().lower() for x in v.split(b','))
    return [(k.lower(),v) for k,v in raw if k.lower() not in forbidden]

async def forward_to_nextjs(request,path,stream=False,client_factory=httpx.AsyncClient):
    try:
        url=proxy_target(path,request.scope.get('query_string',b''))
    except ValueError:
        return Response('Invalid API path',status_code=400)
    client=client_factory(timeout=httpx.Timeout(30,read=None if stream else 30),
                          follow_redirects=False,trust_env=False)
    upstream=None
    try:
        headers=filtered_headers(request.headers.raw,(b'host',b'content-length'))
        outgoing=client.build_request(request.method,url,headers=headers,content=await request.body())
        upstream=await client.send(outgoing,stream=True)
        if stream:
            async def chunks():
                try:
                    async for chunk in upstream.aiter_raw():
                        if chunk: yield chunk
                finally:
                    await upstream.aclose()
                    await client.aclose()
            # Do not turn upstream 401/403/404 or JSON error bodies into 200 SSE.
            response=StreamingResponse(chunks(),status_code=upstream.status_code)
            response.raw_headers=filtered_headers(upstream.headers.raw)
            return response
        body=await upstream.aread()
        response=Response(body,status_code=upstream.status_code)
        # httpx decoded the body; drop upstream framing/encoding, preserve duplicate cookies.
        response.raw_headers+=filtered_headers(upstream.headers.raw,(b'content-length',b'content-encoding'))
        await upstream.aclose()
        await client.aclose()
        return response
    except (httpx.HTTPError,ValueError):
        if upstream is not None: await upstream.aclose()
        await client.aclose()
        return Response('API temporarily unavailable',status_code=503)
    except BaseException:
        if upstream is not None: await upstream.aclose()
        await client.aclose()
        raise

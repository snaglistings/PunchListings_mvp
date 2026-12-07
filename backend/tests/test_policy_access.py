"""No external network, keys, or application data are used."""
import importlib.util
from pathlib import Path
import pytest
import httpx

spec = importlib.util.spec_from_file_location("policy_access", Path(__file__).parents[1] / "policy_access.py")
policy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(policy)


@pytest.mark.parametrize("path", ["/api/classify-job", "/api/credits/checkout", "/api/credits/checkout/status/example"])
def test_native_protected_routes_still_require_authentication(path):
    assert policy.protected_native_route(path, "POST")
    assert not policy.protected_native_route(path, "OPTIONS")


@pytest.mark.parametrize("path", ["/api/credits/packages", "/api/webhook/stripe", "/api/auth/reset-password", "/openapi.json"])
def test_public_routes_and_signed_webhook_remain_independent(path):
    assert not policy.protected_native_route(path, "POST")


@pytest.mark.parametrize("body,expected", [
    ({"authenticated": True, "required": False}, None),
    ({"authenticated": True, "required": True}, None),
    ({"authenticated": True}, None),
    ({"authenticated": False, "required": False}, 401),
    ({}, 503),
    ({"authenticated": "true", "required": False}, 503),
])
def test_authentication_response_decisions(body, expected):
    import asyncio
    seen = {}
    class Client:
        def __init__(self, **options):
            assert options["timeout"] == 8
        async def __aenter__(self):
            return self
        async def __aexit__(self, *args):
            pass
        async def get(self, url, headers):
            seen.update(headers)
            assert url == "http://127.0.0.1:5000/api/auth/session"
            return httpx.Response(200, json=body)
    result = asyncio.run(policy.policy_session({"authorization": "Bearer fixture", "host":"evil.example"}, Client))
    assert (result[0] if result else None) == expected
    assert "host" not in seen


def test_temporary_database_failure_can_be_retried():
    import asyncio
    class Client:
        online = False
        def __init__(self, **options): pass
        async def __aenter__(self): return self
        async def __aexit__(self, *args): pass
        async def get(self, *args, **kwargs):
            if not self.online:
                raise httpx.ConnectError("fixture offline")
            return httpx.Response(200, json={"authenticated":True,"required":False})
    assert asyncio.run(policy.policy_session({}, Client))[0] == 503
    Client.online = True
    assert asyncio.run(policy.policy_session({}, Client)) is None


@pytest.mark.parametrize('change,duplicate,allowed', [({},False,True),({'status':'suspended'},False,False),({'role':'client'},False,False),({'tokenVersion':2},False,False),({'email':'changed@example.test'},False,False),({},True,False)])
def test_native_account_identity_and_revocation(change, duplicate, allowed):
    import asyncio
    row={'_id':'doc','id':'u','role':'pro','email':'u@example.test','tokenVersion':1,**change}
    class Collection:
        def find(self, q, projection):
            assert q=={'id':'u'} and projection=={'password':0}
            return self
        def limit(self,n):
            assert n==2
            return self
        async def to_list(self,length):
            return [row, {**row,'_id':'other'}] if duplicate else [row]
    payload={'type':'access','sub':'u','role':'pro','email':'u@example.test','tv':1}
    assert bool(asyncio.run(policy.current_native_account({'users':Collection()},payload,'pro')))==allowed
    for bad in ({**payload,'type':'preview'},{**payload,'sub':{'$ne':None}}):
        assert asyncio.run(policy.current_native_account({},bad,'pro')) is None

@pytest.mark.parametrize('record,stored_id,role,allowed', [
    ('string:doc','doc','pro',True),
    ('string:doc','replacement','pro',False),
    ('string:doc','doc','admin',False),
    ('objectid:0123456789abcdef01234567','0123456789abcdef01234567','pro',False),
    ('string:0123456789abcdef01234567',policy.ObjectId('0123456789abcdef01234567'),'pro',False),
    ('objectid:0123456789abcdef01234567',policy.ObjectId('0123456789abcdef01234567'),'pro',True),
    (None,'doc','pro',False),
])
def test_native_oauth_record_binding(record, stored_id, role, allowed):
    import asyncio
    row={'_id':stored_id,'id':'u','role':role,'email':'u@example.test','tokenVersion':1}
    class Collection:
        def find(self, *args): return self
        def limit(self, n): return self
        async def to_list(self, length): return [row]
    payload={'type':'access','sub':'u','role':role,'email':'u@example.test','tv':1,'record':record}
    assert bool(asyncio.run(policy.current_native_account({'users':Collection()},payload)))==allowed

import asyncio
import json
import os
import sys
from pathlib import Path
from datetime import datetime, timezone
import httpx
import pytest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import groq_classification as g

ENV={"APP_ENV":"staging","GROQ_ENABLED":"true","GROQ_LIVE_APPROVED":"true","GROQ_API_KEY":"fixture-not-a-real-key","GROQ_BUDGET_BOUND_APPROVED":"true","GROQ_MAX_ATTEMPT_COST_MICROUSD":"1000","GROQ_DAILY_BUDGET_MICROUSD":"200000"}
ACTOR={"_id":"fixture-account","name":"Jane Example","email":"jane@example.test"}
TRADES=[{"id":"t1","slug":"gates","name":"Gates"},{"id":"t2","slug":"plumbing","name":"Plumbing"},{"id":"t3","slug":"inactive","name":"Inactive","active":False}]
SKILLS=[{"id":"s1","name":"Gate repair","serviceId":"t1"},{"id":"s2","name":"Pipes","serviceId":"t2"},{"id":"bad","name":"Bad","tradeId":"t1","serviceId":"t2"},{"id":"off","name":"Off","serviceId":"t1","active":False}]
def result(trade="t1",skills=None,**extra):
    return json.dumps({"tradeId":trade,"skillIds":["s1"] if skills is None else skills,"timing":"Flexible",**extra})
def test_activation_is_explicit_and_environment_bound():
    for change in ({"GROQ_ENABLED":"false"},{"GROQ_LIVE_APPROVED":"false"},{"APP_ENV":"isolated"},{"GROQ_API_KEY":""}):
        with pytest.raises(g.ClassificationError,match="AI_NOT_CONFIGURED"): g.config({**ENV,**change})
    assert g.config(ENV)["daily"]==25
    for patch in ({"GROQ_BUDGET_BOUND_APPROVED":"false"},{"GROQ_MAX_ATTEMPT_COST_MICROUSD":"0"},{"GROQ_DAILY_BUDGET_MICROUSD":"999"}):
        with pytest.raises(g.ClassificationError,match="AI_BUDGET_"): g.config({**ENV,**patch})
    with pytest.raises(g.ClassificationError): g.config({**ENV,"GROQ_MAX_REQUESTS_PER_MINUTE":"999"})
def test_catalog_and_strict_validation():
    c=g.build_catalog(TRADES,SKILLS)
    assert set(c)=={"t1","t2"} and set(c["t1"]["skills"])=={"s1"}
    assert g.validate_output(result(),c)["requiredSkillIds"]==["s1"]
    for raw in (result("missing"),result(skills=["s2"]),result(skills=["s1","s1"]),result(skills=["bad"]),result(creditCost=1),result(budget="cheap"),"[]","not json"):
        with pytest.raises(g.ClassificationError,match="AI_INVALID_RECOMMENDATION"): g.validate_output(raw,c)
    assert "t1" not in g.build_catalog(TRADES+[TRADES[0]],SKILLS)
def test_known_privacy_patterns_removed():
    text=g.privacy_text("Jane Example at 123 Main Street, jane@example.test, 404-555-0100; password: secret123; https://example.test/private; gate jammed",ACTOR)
    for value in ("Jane Example","123 Main Street","jane@example.test","404-555-0100","secret123","https://"): assert value not in text
    assert "gate jammed" in text
def test_disabled_or_unconsented_never_calls_db_or_provider():
    def forbidden(**kw): raise AssertionError("provider called")
    for env,consent,code in [({},True,"AI_NOT_CONFIGURED"),(ENV,False,"AI_CONSENT_REQUIRED")]:
        with pytest.raises(g.ClassificationError,match=code): asyncio.run(g.classify(None,ACTOR,"gate repair",consent,env=env,client_factory=forbidden))

@pytest.mark.skipif(os.environ.get("GROQ_TEST_MONGO")!="true",reason="requires dedicated disposable Mongo")
def test_isolated_mongo_quota_and_mock_provider():
    from motor.motor_asyncio import AsyncIOMotorClient
    async def exercise():
        from groq_live_qualification import check_environment
        check_environment(os.environ)
        assert os.environ["GROQ_TEST_MONGO_URI"]=="mongodb://127.0.0.1:27017"
        client=AsyncIOMotorClient("mongodb://127.0.0.1:27017",serverSelectionTimeoutMS=3000)
        db=client["groq_qualification_disposable"]
        if await db.list_collection_names():
            client.close()
            raise RuntimeError("Fresh disposable database required")
        await db["services"].insert_many(TRADES)
        await db["skills"].insert_many(SKILLS)
        calls=[]
        async def handler(req):
            assert str(req.url)==g.URL
            data=json.loads(req.content)
            assert "jane@example.test" not in req.content.decode()
            assert data["response_format"]["json_schema"]["strict"] is True
            calls.append(req)
            if len(calls)==1: return httpx.Response(429)
            return httpx.Response(200,json={"choices":[{"message":{"content":result()}}],"usage":{"prompt_tokens":100,"completion_tokens":10,"total_tokens":110}})
        def factory(**kwargs):
            assert kwargs["follow_redirects"] is False and kwargs["trust_env"] is False
            return httpx.AsyncClient(transport=httpx.MockTransport(handler),**kwargs)
        env={**ENV,"GROQ_MAX_REQUESTS_PER_MINUTE":"2","GROQ_MAX_ATTEMPTS_DAILY":"2"}
        try:
            # Missing provisioned usage storage must never reach the provider.
            from pymongo.errors import OperationFailure
            with pytest.raises((g.ClassificationError,OperationFailure)):
                await g.classify(db,ACTOR,"gate repair",True,env=env,client_factory=factory)
            assert len(calls)==0
            await db[g.COLLECTION].create_index([("scope",1),("day",1)],name="ai_usage_scope_day_review")
            r=await g.classify(db,ACTOR,"gate repair jane@example.test",True,env=env,client_factory=factory)
            assert r["tradeId"]=="t1" and "creditCost" not in r and "budget" not in r and len(calls)==2
            with pytest.raises(g.ClassificationError,match="AI_RATE_LIMIT"): await g.classify(db,ACTOR,"gate repair",True,env=env,client_factory=factory)
            assert len(calls)==2
            day=datetime.now(timezone.utc).strftime("%Y-%m-%d")
            usage=await db[g.COLLECTION].find_one({"_id":day+":global"})
            assert usage["attempts"]==2 and usage["responses"]==1 and usage["prompt_tokens"]==100
            assert usage["reserved_cost_microusd"]==2000
            assert await db["services"].count_documents({})==len(TRADES)
            assert await db["skills"].count_documents({})==len(SKILLS)
            assert "leads" not in await db.list_collection_names()
            # Concurrent reservations on a distinct date cannot exceed either bound.
            moment=datetime(2020,1,1,tzinfo=timezone.utc)
            cfg={"minute":20,"daily":20,"global_daily":20,"max_attempt_cost_microusd":1000,"daily_budget_microusd":3500}
            async def attempt():
                try: await g.reserve(db,ACTOR,cfg,now=moment); return True
                except g.ClassificationError: return False
            assert sum(await asyncio.gather(*(attempt() for _ in range(20))))==3
            reserved=await db[g.COLLECTION].find_one({"_id":"2020-01-01:global"})
            assert reserved["attempts"]==3 and reserved["reserved_cost_microusd"]==3000
            assert await attempt() is False
        finally:
            await client.drop_database("groq_qualification_disposable")
            client.close()
    asyncio.run(exercise())

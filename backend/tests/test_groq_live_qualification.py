import asyncio
import json
import os
import sys
from pathlib import Path
import pytest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import groq_live_qualification as q

def test_dry_run_and_live_denial_are_offline(monkeypatch,capsys):
    def forbidden(*args,**kwargs): raise AssertionError("network or database attempted")
    monkeypatch.setattr(q,"main_mock",forbidden)
    monkeypatch.setattr(q.httpx,"AsyncClient",forbidden)
    monkeypatch.setenv("GROQ_API_KEY","must-not-be-printed")
    assert q.main([])==0
    dry=json.loads(capsys.readouterr().out)
    assert dry["liveCalls"]==0 and dry["maxAttempts"]==1 and dry["liveEnabled"] is False
    assert q.main(["--mode","live"])==2
    output=capsys.readouterr().out
    assert "must-not-be-printed" not in output
    assert json.loads(output)["liveCalls"]==0

def test_mock_environment_refuses_live_and_application_configuration():
    env={"GITHUB_ACTIONS":"true","GITHUB_SHA":"a"*40,"GROQ_TEST_MONGO":"true","GROQ_TEST_MONGO_URI":q.URI,"GROQ_ENABLED":"false","GROQ_LIVE_APPROVED":"false"}
    assert q.check_environment(env)=="a"*40
    for key,value in [("GITHUB_ACTIONS","false"),("GITHUB_SHA","bad"),("GROQ_TEST_MONGO_URI","mongodb://remote"),("GROQ_ENABLED","true"),("GROQ_LIVE_APPROVED","true"),("GROQ_API_KEY","fixture"),("MONGO_URL",q.URI),("DB_NAME","punchlistings")]:
        with pytest.raises(RuntimeError): q.check_environment({**env,key:value})

def test_refuse_wrong_database_before_access():
    class Wrong:
        name="punchlistings"
        async def list_collection_names(self): raise AssertionError("database accessed")
    with pytest.raises(RuntimeError,match="identity"): asyncio.run(q.run_mock(Wrong(),"a"*40))

@pytest.mark.skipif(os.environ.get("GROQ_TEST_MONGO")!="true",reason="dedicated CI Mongo only")
def test_one_attempt_and_preserve_outcome_in_disposable_mongo():
    from motor.motor_asyncio import AsyncIOMotorClient
    sha=q.check_environment(os.environ)
    async def exercise():
        client=AsyncIOMotorClient(q.URI,serverSelectionTimeoutMS=3000)
        D=client[q.DB]
        try:
            result=await q.run_mock(D,sha)
            assert result["outcome"]=="PASS" and result["liveCalls"]==0 and result["attempts"]==1
            assert result["responses"]==1 and result["promptTokens"]==100
            with pytest.raises(RuntimeError,match="Fresh"): await q.run_mock(D,sha)
            await client.drop_database(q.DB)
            limited=await q.run_mock(D,sha,response_status=429)
            assert limited["outcome"]=="AI_PROVIDER_RATE_LIMIT" and limited["attempts"]==1
            assert limited["responses"]==0 and limited["unknownOutcome"] is True
        finally:
            client.close()
    asyncio.run(exercise())

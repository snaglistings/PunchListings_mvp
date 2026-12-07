"""Dedicated non-web Groq qualification entry point; mock-only until live approval.
No application runtime configuration is changed and no real provider key is read.
"""
import argparse
import asyncio
import hashlib
import json
import os
import re
from datetime import datetime, timezone
import httpx
from groq_classification import MODEL, URL, COLLECTION, _classify_with_config, ClassificationError

URI="mongodb://127.0.0.1:27017"
DB="groq_live_design_disposable"
ACTOR={"_id":"synthetic-qualification-account"}
TRADE={"_id":"test-trade-plumbing","id":"test-trade-plumbing","slug":"test-plumbing","name":"Plumbing","active":True}
SKILL={"_id":"test-skill-pipe-repair","id":"test-skill-pipe-repair","serviceId":TRADE["id"],"serviceSlug":TRADE["slug"],"name":"Pipe repair","active":True}
DESCRIPTION="Repair a leaking pipe."
FIXTURE_HASH=hashlib.sha256(json.dumps([TRADE,SKILL,DESCRIPTION],sort_keys=True,separators=(",",":")).encode()).hexdigest()
CFG={"key":"mock-only-not-a-secret","minute":1,"daily":1,"global_daily":1}

def check_environment(env):
    if (env.get("GITHUB_ACTIONS")!="true" or env.get("GROQ_TEST_MONGO")!="true"
        or env.get("GROQ_TEST_MONGO_URI")!=URI or env.get("GROQ_ENABLED")!="false"
        or env.get("GROQ_LIVE_APPROVED")!="false" or env.get("GROQ_API_KEY")
        or env.get("MONGO_URL") or env.get("DB_NAME")):
        raise RuntimeError("Dedicated disposable mock runner required")
    sha=env.get("GITHUB_SHA","")
    if not re.fullmatch(r"[a-f0-9]{40}",sha): raise RuntimeError("Exact test commit required")
    return sha

async def run_mock(D,sha,*,response_status=200,approval_receipt=None):
    if D.name!=DB: raise RuntimeError("Disposable database identity required")
    if await D.list_collection_names(): raise RuntimeError("Fresh disposable database required")
    await D["services"].insert_one(dict(TRADE))
    await D["skills"].insert_one(dict(SKILL))
    await D[COLLECTION].create_index([("scope",1),("day",1)],name="ai_usage_scope_day_review")
    if approval_receipt is not None and (approval_receipt.get("commit")!=sha or approval_receipt.get("fixtureHash")!=FIXTURE_HASH or approval_receipt.get("maxAttempts")!=1):
        raise RuntimeError("Mock approval receipt mismatch")
    calls=0
    async def handler(req):
        nonlocal calls
        calls+=1
        if calls!=1 or str(req.url)!=URL: raise AssertionError("unexpected dispatch")
        body=json.loads(req.content)
        if body["model"]!=MODEL or body["max_completion_tokens"]!=1024: raise AssertionError("unexpected model or output cap")
        if json.loads(body["messages"][1]["content"])["description"]!=DESCRIPTION: raise AssertionError("unexpected fixture")
        if response_status!=200: return httpx.Response(response_status)
        return httpx.Response(200,json={"choices":[{"message":{"content":json.dumps({"tradeId":TRADE["id"],"skillIds":[SKILL["id"]],"timing":"Flexible"})}}],"usage":{"prompt_tokens":100,"completion_tokens":10,"total_tokens":110}})
    def factory(**kw): return httpx.AsyncClient(transport=httpx.MockTransport(handler),**kw)
    outcome="PASS"
    try:
        result=await _classify_with_config(D,ACTOR,DESCRIPTION,True,CFG,client_factory=factory,max_attempts=1)
        if result["tradeId"]!=TRADE["id"] or result["requiredSkillIds"]!=[SKILL["id"]]: raise AssertionError("fixture mismatch")
    except ClassificationError as exc:
        outcome=exc.code
    global_row=await D[COLLECTION].find_one({"scope":"global"})
    account_row=await D[COLLECTION].find_one({"scope":"account"})
    if calls!=1 or not global_row or not account_row or global_row["attempts"]!=1 or account_row["attempts"]!=1:
        raise AssertionError("one-shot accounting mismatch")
    if set(await D.list_collection_names())!={"services","skills",COLLECTION}: raise AssertionError("unexpected collections")
    if await D["services"].count_documents({})!=1 or await D["skills"].count_documents({})!=1: raise AssertionError("fixture changed")
    return {"mode":"mock-only","commit":sha,"model":MODEL,"fixtureHash":FIXTURE_HASH,"outcome":outcome,
            "attempts":global_row["attempts"],"responses":global_row.get("responses",0),
            "promptTokens":global_row.get("prompt_tokens",0),"completionTokens":global_row.get("completion_tokens",0),
            "unknownOutcome":not bool(global_row.get("responses")),"liveCalls":0}

async def run_authorized_mock(D,sha,*,record,signature,public_key,journal,runner_id,now=None,response_status=200):
    """Exercise the signed pre-dispatch gate with mock transport only."""
    from groq_live_approval import consume
    if D.name!=DB or await D.list_collection_names():
        raise RuntimeError("Fresh disposable database required")
    receipt=consume(record,signature,public_key,journal,commit=sha,runner_id=runner_id,
                    database_id=D.name,fixture_hash=FIXTURE_HASH,now=now)
    return await run_mock(D,sha,response_status=response_status,approval_receipt=receipt)

async def main_mock():
    sha=check_environment(os.environ)
    from motor.motor_asyncio import AsyncIOMotorClient
    client=AsyncIOMotorClient(URI,serverSelectionTimeoutMS=3000)
    try:
        evidence=await run_mock(client[DB],sha)
        print(json.dumps(evidence,sort_keys=True))
        return 0 if evidence["outcome"]=="PASS" else 1
    finally:
        client.close()

def main(argv=None):
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--mode",choices=("dry-run","mock","live"),default="dry-run")
    args=p.parse_args(argv)
    if args.mode=="live":
        # An owner-approved live execution implementation is a separate gate.
        # Do not read keys, connect to Mongo, or instantiate HTTP in this mode.
        print(json.dumps({"mode":"live","outcome":"BLOCKED_PENDING_SEPARATE_APPROVAL_AND_LIVE_TRANSPORT_REVIEW","liveCalls":0}))
        return 2
    if args.mode=="dry-run":
        print(json.dumps({"mode":"dry-run","model":MODEL,"fixtureHash":FIXTURE_HASH,"maxAttempts":1,"liveCalls":0,"liveEnabled":False},sort_keys=True))
        return 0
    return asyncio.run(main_mock())

if __name__=="__main__":
    raise SystemExit(main())

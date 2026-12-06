"""Policy settlement tests against disposable MongoDB; no external calls."""
import asyncio,os,sys
import pytest
from pathlib import Path
from uuid import uuid4
from hashlib import sha256
from types import SimpleNamespace
from motor.motor_asyncio import AsyncIOMotorClient
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from reversal_ledger import record_reversal,reconcile_reversals,settlement_target
from payment_ledger import PaymentConflict

def test_reversal_policy():
 async def run():
    name=os.environ["DB_NAME"]
    assert name.startswith("policy_staging_") and os.environ["CONFIRM_ISOLATED_STAGING"]=="true"
    assert os.environ["MONGO_URL"]==f"mongodb://127.0.0.1:42491/{name}"
    client=AsyncIOMotorClient(os.environ["MONGO_URL"])
    D=client[name+"_reversal_test"]
    try:
        i=uuid4().hex;sid="cs_test_"+i;key=sha256(sid.encode()).hexdigest()
        t={"_id":i,"id":i,"sessionId":sid,"proId":"p"+i,"userId":"u"+i,"packageId":"starter","credits":10,"couponBonus":5,"amountCents":1200,"currency":"usd","liveMode":False,"fulfillmentVersion":1,"reversalPolicyVersion":1,"paymentStatus":"paid","fulfillmentState":"completed"}
        await D["payment_transactions"].insert_one(t)
        await D["pro_profiles"].insert_one({"id":t["proId"],"userId":t["userId"],"credits":8,"paymentGrants":{key:10},"couponGrants":{key:5}})
        async def event(kind,oid,status,amount,eid):
            ev=SimpleNamespace(event_id=eid,event_type="refund.updated" if kind=="refund" else "charge.dispute.closed",object_id=oid,livemode=False)
            evidence={"objectId":oid,"kind":kind,"chargeId":"ch_"+i,"intentId":"pi_"+i,"sessionId":sid,"liveMode":False,"currency":"usd","originalAmount":1200,"amount":amount,"status":status,"metadata":{"internalId":i,"userId":t["userId"],"proId":t["proId"],"packageId":"starter","credits":"10"}}
            await record_reversal(D,ev,evidence)
        async def verify(balance,target,deducted,liability):
            p=await D["pro_profiles"].find_one({"id":t["proId"]})
            assert p["credits"]==balance
            s=p["reversalSettlements"][key]
            assert (s["target"],s["deducted"],s["liability"])==(target,deducted,liability)
        profile=await D["pro_profiles"].find_one({"id":t["proId"]})
        await D["payment_transactions"].update_one({"_id":i},{"$set":{"grantProfileDocumentId":profile["_id"]}})
        duplicate=await D["pro_profiles"].insert_one({"id":t["proId"],"userId":t["userId"],"credits":40,"paymentGrants":{key:10},"couponGrants":{key:5}})
        with pytest.raises(PaymentConflict): await event("refund","re_1","succeeded",300,"evt_1")
        assert (await D["pro_profiles"].find_one({"_id":profile["_id"]}))["credits"]==8
        assert (await D["pro_profiles"].find_one({"_id":duplicate.inserted_id}))["credits"]==40
        await D["pro_profiles"].delete_one({"_id":duplicate.inserted_id})
        await asyncio.gather(*(event("refund","re_1","succeeded",300,"evt_1") for _ in range(8)))
        await verify(4,4,4,0)
        await event("refund","re_1","succeeded",300,"evt_2")
        await verify(4,4,4,0)
        await event("dispute","du_overlap","lost",300,"evt_overlap")
        await verify(4,4,4,0)
        p=await D["pro_profiles"].find_one({"id":t["proId"]})
        assert p["reversalSettlements"][key]["overlapReview"] is True
        assert p["reversalSettlements"][key]["lostDisputeCents"]==300
        await event("dispute","du_overlap","won",300,"evt_overlap_won")
        await verify(4,4,4,0)
        p=await D["pro_profiles"].find_one({"id":t["proId"]})
        assert p["reversalSettlements"][key]["overlapReview"] is False
        await event("dispute","du_1","needs_response",1200,"evt_3")
        await verify(4,4,4,0)
        await event("dispute","du_1","lost",1200,"evt_4")
        await verify(0,15,8,7)
        await asyncio.gather(*(event("dispute","du_1","won",1200,"evt_5") for _ in range(8)))
        await verify(4,4,4,0)
        await event("dispute","du_1","lost",1200,"evt_6")
        await verify(4,4,4,0)
        await event("refund","re_2","succeeded",900,"evt_7")
        await verify(0,15,8,7)
        await reconcile_reversals(D)
        await verify(0,15,8,7)
        assert await D["credits_transactions"].count_documents({"type":"stripe_reversal"})==4
        assert await D["audit_logs"].count_documents({"action":"stripe.reversal_settlement"})==4
        # Missing or truncated journals must never replay an already deducted receipt.
        original=(await D["pro_profiles"].find_one({"id":t["proId"]}))["reversalSettlements"][key]
        path="reversalSettlements."+key
        await D["pro_profiles"].update_one({"id":t["proId"]},{"$unset":{path:1}})
        with pytest.raises(PaymentConflict,match="missing retained receipt"):
            await event("refund","re_2","succeeded",900,"evt_7")
        assert (await D["pro_profiles"].find_one({"id":t["proId"]}))["credits"]==0
        await D["pro_profiles"].update_one({"id":t["proId"]},{"$set":{path:{**original,"journal":original["journal"][:-1]}}})
        with pytest.raises(PaymentConflict,match="journal requires"):
            await event("refund","re_2","succeeded",900,"evt_7")
        assert await D["credits_transactions"].count_documents({"type":"stripe_reversal"})==4
        await D["pro_profiles"].update_one({"id":t["proId"]},{"$set":{path:original}})
        await event("refund","re_2","succeeded",900,"evt_7")
        await verify(0,15,8,7)
        # Each isolated transaction experiences a lost acknowledgement at a
        # separate durable write: event, balance/journal, ledger, audit.
        for stage in range(1,5):
            i=uuid4().hex;sid="cs_test_"+i;key=sha256(sid.encode()).hexdigest()
            t={**t,"_id":i,"id":i,"sessionId":sid,"proId":"p"+i,"userId":"u"+i}
            await D["payment_transactions"].insert_one(t)
            await D["pro_profiles"].insert_one({"id":t["proId"],"userId":t["userId"],"credits":8,"paymentGrants":{key:10},"couponGrants":{key:5}})
            writes=0
            class WrappedCollection:
                def __init__(self,c): self.c=c
                def __getattr__(self,k): return getattr(self.c,k)
                async def update_one(self,*args,**kw):
                    nonlocal writes
                    result=await self.c.update_one(*args,**kw)
                    writes+=1
                    if writes==stage: raise RuntimeError("lost acknowledgement")
                    return result
            class Wrapped:
                def __getitem__(self,k): return WrappedCollection(D[k])
            ev=SimpleNamespace(event_id="evt_"+i,event_type="refund.updated",object_id="re_"+i,livemode=False)
            evidence={"objectId":ev.object_id,"kind":"refund","chargeId":"ch_"+i,"intentId":"pi_"+i,"sessionId":sid,"liveMode":False,"currency":"usd","originalAmount":1200,"amount":300,"status":"succeeded","metadata":{"internalId":i,"userId":t["userId"],"proId":t["proId"],"packageId":"starter","credits":"10"}}
            try:
                await record_reversal(Wrapped(),ev,evidence)
                assert False,"lost acknowledgement not exercised"
            except RuntimeError as exc:
                assert str(exc)=="lost acknowledgement"
            await reconcile_reversals(D)
            await reconcile_reversals(D)
            await verify(4,4,4,0)
            assert await D["credits_transactions"].count_documents({"sessionId":sid,"type":"stripe_reversal"})==1
            assert await D["audit_logs"].count_documents({"operationId":"reversal:"+key+":1"})==1
        print("PASS: reversal overlap metadata and four interrupted financial writes")
    finally:
        await client.drop_database(D.name);client.close()
 asyncio.run(run())


def test_reversal_retention_boundaries():
 from datetime import datetime,UTC
 from reversal_ledger import settle_reversal,MAX_REVERSAL_PROFILE_BYTES
 async def run():
    name=os.environ["DB_NAME"]
    assert name.startswith("policy_staging_") and os.environ["CONFIRM_ISOLATED_STAGING"]=="true"
    assert os.environ["MONGO_URL"]==f"mongodb://127.0.0.1:42491/{name}"
    client=AsyncIOMotorClient(os.environ["MONGO_URL"])
    D=client[name+"_reversal_capacity_test"]
    try:
        sid="cs_test_boundary";key=sha256(sid.encode()).hexdigest();now=datetime.now(UTC)
        p={"id":"p","userId":"u","credits":20,"paymentGrants":{key:10}}
        pid=(await D["pro_profiles"].insert_one(p)).inserted_id
        t={"_id":"t","id":"t","sessionId":sid,"proId":"p","userId":"u","grantProfileDocumentId":pid,"credits":10,"amountCents":1000,"couponBonus":0,"paymentStatus":"paid","fulfillmentState":"completed","reversalPolicyVersion":1}
        await D["payment_transactions"].insert_one(t)
        path="reversalSettlements."+key
        # A valid alternating debit/restore journal ends with original balance.
        journal=[{"version":n,"target":n%2,"liability":0,"delta":-1 if n%2 else 1,"before":20 if n%2 else 19,"after":19 if n%2 else 20,"at":now} for n in range(1,101)]
        state={"version":100,"target":0,"deducted":0,"liability":0,"journal":journal}
        await D["pro_profiles"].update_one({"_id":pid},{"$set":{path:state}})
        event={"sessionId":sid,"settlementPolicyVersion":1,"kind":"refund","objectId":"r","providerStatus":"succeeded","amountCents":100}
        await D["payment_reversal_events"].insert_one({"_id":"e",**event})
        with pytest.raises(PaymentConflict,match="journal limit"):
            await settle_reversal(D,t)
        saved=await D["pro_profiles"].find_one({"_id":pid})
        assert saved["credits"]==20 and len(saved["reversalSettlements"][key]["journal"])==100
        assert await D["credits_transactions"].count_documents({"sessionId":sid})==100
        # 501 retained event records block advancement, even if duplicate object IDs.
        await D["payment_reversal_events"].insert_many([{"_id":"duplicate-"+str(i),**event} for i in range(500)])
        with pytest.raises(PaymentConflict,match="evidence limit"):
            await settle_reversal(D,t)
        assert (await D["pro_profiles"].find_one({"_id":pid}))["credits"]==20
        assert await D["payment_reversal_events"].count_documents({"sessionId":sid})==501
        # A separate oversized profile must not receive a new reversal debit.
        sid2="cs_test_large";key2=sha256(sid2.encode()).hexdigest()
        pid2=(await D["pro_profiles"].insert_one({"id":"p2","userId":"u2","credits":20,"paymentGrants":{key2:10},"padding":"x"*MAX_REVERSAL_PROFILE_BYTES})).inserted_id
        t2={**t,"_id":"t2","id":"t2","sessionId":sid2,"proId":"p2","userId":"u2","grantProfileDocumentId":pid2}
        await D["payment_transactions"].insert_one(t2)
        await D["payment_reversal_events"].insert_one({**event,"_id":"e2","sessionId":sid2})
        with pytest.raises(PaymentConflict,match="profile storage limit"):
            await settle_reversal(D,t2)
        assert (await D["pro_profiles"].find_one({"_id":pid2},{"credits":1,"reversalSettlements":1}))["credits"]==20
        assert await D["credits_transactions"].count_documents({"sessionId":sid2})==0
    finally:
        await client.drop_database(D.name);client.close()
 asyncio.run(run())

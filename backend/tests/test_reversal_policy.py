"""Policy settlement tests against disposable MongoDB; no external calls."""
import asyncio,os,sys
from pathlib import Path
from uuid import uuid4
from hashlib import sha256
from types import SimpleNamespace
from motor.motor_asyncio import AsyncIOMotorClient
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from reversal_ledger import record_reversal,reconcile_reversals,settlement_target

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
        await asyncio.gather(*(event("refund","re_1","succeeded",300,"evt_1") for _ in range(8)))
        await verify(4,4,4,0)
        await event("refund","re_1","succeeded",300,"evt_2")
        await verify(4,4,4,0)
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
    finally:
        await client.drop_database(D.name);client.close()
 asyncio.run(run())

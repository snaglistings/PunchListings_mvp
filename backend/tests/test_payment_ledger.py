"""Real disposable MongoDB: verified payment binding and lost acknowledgements."""
import asyncio
import os
import sys
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4
import pytest
from motor.motor_asyncio import AsyncIOMotorClient
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from payment_ledger import fulfill_payment, reconcile_payments, PaymentConflict

def test_payment_concurrency_and_interruption():
    async def exercise():
        name=os.environ["DB_NAME"]
        assert name.startswith("policy_staging_")
        assert os.environ["CONFIRM_ISOLATED_STAGING"]=="true"
        assert os.environ["MONGO_URL"]==f"mongodb://127.0.0.1:42491/{name}"
        client=AsyncIOMotorClient(os.environ["MONGO_URL"])
        D=client[name+"_payment_test"]
        try:
            async def make():
                ident=uuid4().hex
                txn={"_id":ident,"id":ident,"sessionId":"cs_test_"+ident,"proId":"p"+ident,"userId":"u"+ident,"packageId":"starter","credits":10,"amount":12.0,"amountCents":1200,"currency":"usd","liveMode":False,"fulfillmentVersion":1,"paymentStatus":"unpaid","fulfillmentState":"unverified"}
                await D["pro_profiles"].insert_one({"id":txn["proId"],"userId":txn["userId"],"credits":20})
                await D["payment_transactions"].insert_one(txn)
                e=SimpleNamespace(session_id=txn["sessionId"],status="complete",payment_status="paid",amount_total=1200,currency="usd",livemode=False,mode="payment",metadata={"internalId":ident,"proId":txn["proId"],"userId":txn["userId"],"packageId":"starter","credits":"10"})
                return txn,e
            async def verify(t):
                assert (await D["pro_profiles"].find_one({"id":t["proId"]}))["credits"]==30
                assert await D["credits_transactions"].count_documents({"proId":t["proId"]})==1
                assert await D["notifications"].count_documents({"userId":t["userId"]})==1
                assert (await D["payment_transactions"].find_one({"_id":t["_id"]}))["fulfillmentState"]=="completed"
            t,e=await make()
            for field,value in [("amount_total",1),("currency","eur"),("livemode",True),("session_id","wrong"),("payment_status","unpaid"),("mode","subscription")]:
                bad=SimpleNamespace(**vars(e));setattr(bad,field,value)
                with pytest.raises(PaymentConflict): await fulfill_payment(D,t,bad)
            assert (await D["pro_profiles"].find_one({"id":t["proId"]}))["credits"]==20
            await asyncio.gather(*(fulfill_payment(D,t,e) for _ in range(12)),return_exceptions=True)
            await fulfill_payment(D,t,e);await verify(t)
            for stage in range(1,6):
                t,e=await make()
                counter=[0]
                class Collection:
                    def __init__(self,c): self.c=c
                    def __getattr__(self,k): return getattr(self.c,k)
                    async def update_one(self,*a,**kw):
                        result=await self.c.update_one(*a,**kw)
                        counter[0]+=1
                        if counter[0]==stage: raise RuntimeError("lost acknowledgement")
                        return result
                class Wrapped:
                    def __getitem__(self,k): return Collection(D[k])
                with pytest.raises(RuntimeError): await fulfill_payment(Wrapped(),t,e)
                await reconcile_payments(D)
                await verify(t)
        finally:
            await client.drop_database(D.name)
            client.close()
    asyncio.run(exercise())

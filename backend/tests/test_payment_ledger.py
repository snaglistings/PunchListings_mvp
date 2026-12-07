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
            dup=await D["payment_transactions"].insert_one({**t,"_id":"duplicate-"+t["_id"]})
            with pytest.raises(PaymentConflict): await fulfill_payment(D,t,e)
            assert (await D["pro_profiles"].find_one({"id":t["proId"]}))["credits"]==20
            await D["payment_transactions"].delete_one({"_id":dup.inserted_id})
            await asyncio.gather(*(fulfill_payment(D,t,e) for _ in range(12)),return_exceptions=True)
            await fulfill_payment(D,t,e);await verify(t)
            # A lost marker plus an existing durable receipt is not a new grant.
            from hashlib import sha256
            key=sha256(t["sessionId"].encode()).hexdigest()
            profile=await D["pro_profiles"].find_one({"id":t["proId"]})
            await D["payment_transactions"].update_one({"_id":t["_id"]},{"$set":{"fulfillmentState":"pending"}})
            await D["pro_profiles"].update_one({"_id":profile["_id"]},{"$unset":{"paymentGrants."+key:1}})
            with pytest.raises(PaymentConflict,match="marker or receipt conflict"):
                await fulfill_payment(D,t)
            assert (await D["pro_profiles"].find_one({"_id":profile["_id"]}))["credits"]==30
            assert await D["credits_transactions"].count_documents({"stripeSessionId":t["sessionId"]})==1
            await D["pro_profiles"].update_one({"_id":profile["_id"]},{"$set":{"paymentGrants."+key:10}})
            await fulfill_payment(D,t);await verify(t)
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


def test_coupon_capacity_and_interruption():
    from coupon_ledger import snapshot_coupon
    async def exercise():
        name=os.environ["DB_NAME"]
        assert os.environ["CONFIRM_ISOLATED_STAGING"]=="true" and name.startswith("policy_staging_")
        assert os.environ["MONGO_URL"]==f"mongodb://127.0.0.1:42491/{name}"
        client=AsyncIOMotorClient(os.environ["MONGO_URL"])
        D=client[name+"_coupon_test"]
        try:
            async def coupon(capacity):
                code=uuid4().hex.upper()
                await D["coupons"].insert_one({"code":code,"percentOff":50,"maxUses":capacity,"timesUsed":0})
                return await snapshot_coupon(D,code,10)
            async def make(snap):
                ident=uuid4().hex
                txn={"_id":ident,"id":ident,"sessionId":"cs_test_"+ident,"proId":"p"+ident,"userId":"u"+ident,"packageId":"starter","credits":10,"amount":12.0,"amountCents":1200,"currency":"usd","liveMode":False,"fulfillmentVersion":1,"paymentStatus":"unpaid","fulfillmentState":"unverified","couponSnapshot":snap}
                await D["pro_profiles"].insert_one({"id":txn["proId"],"userId":txn["userId"],"credits":20})
                await D["payment_transactions"].insert_one(txn)
                e=SimpleNamespace(session_id=txn["sessionId"],status="complete",payment_status="paid",amount_total=1200,currency="usd",livemode=False,mode="payment",metadata={"internalId":ident,"proId":txn["proId"],"userId":txn["userId"],"packageId":"starter","credits":"10"})
                return txn,e
            async def verify(t,bonus):
                assert (await D["pro_profiles"].find_one({"id":t["proId"]}))["credits"]==30+bonus
                assert await D["credits_transactions"].count_documents({"proId":t["proId"],"type":"promo"})==int(bool(bonus))
                assert await D["credits_transactions"].count_documents({"proId":t["proId"],"type":"purchase"})==1
                row=await D["payment_transactions"].find_one({"_id":t["_id"]})
                assert row["couponBonus"]==bonus and row["fulfillmentState"]=="completed"
            snap=await coupon(2)
            pairs=[await make(snap) for _ in range(8)]
            await asyncio.gather(*(fulfill_payment(D,t,e) for t,e in pairs),return_exceptions=True)
            bonuses=[]
            for t,e in pairs:
                row=await fulfill_payment(D,t,e)
                bonuses.append(row["couponBonus"])
                await verify(t,row["couponBonus"])
            assert sorted(bonuses)==[0]*6+[5]*2
            assert (await D["coupons"].find_one({"_id":snap["couponId"]}))["timesUsed"]==2
            from hashlib import sha256
            # Choose an actual coupon winner.
            for candidate,ev in pairs:
                if (await D["payment_transactions"].find_one({"_id":candidate["_id"]}))["couponBonus"]==5:
                    t,e=candidate,ev;break
            key=sha256(t["sessionId"].encode()).hexdigest()
            profile=await D["pro_profiles"].find_one({"id":t["proId"]})
            await D["payment_transactions"].update_one({"_id":t["_id"]},{"$set":{"fulfillmentState":"pending"}})
            await D["pro_profiles"].update_one({"_id":profile["_id"]},{"$unset":{"couponGrants."+key:1}})
            with pytest.raises(RuntimeError,match="marker or receipt conflict"):
                await fulfill_payment(D,t)
            assert (await D["pro_profiles"].find_one({"_id":profile["_id"]}))["credits"]==35
            assert await D["credits_transactions"].count_documents({"paymentSessionId":t["sessionId"]})==1
            await D["pro_profiles"].update_one({"_id":profile["_id"]},{"$set":{"couponGrants."+key:5}})
            await fulfill_payment(D,t);await verify(t,5)
            # Loss of coupon capacity evidence must not increment usage again.
            await D["payment_transactions"].update_one({"_id":t["_id"]},{"$set":{"fulfillmentState":"pending"}})
            await D["coupons"].update_one({"_id":snap["couponId"]},{"$unset":{"paymentClaims."+key:1}})
            with pytest.raises(RuntimeError,match="capacity claim missing"):
                await fulfill_payment(D,t)
            assert (await D["coupons"].find_one({"_id":snap["couponId"]}))["timesUsed"]==2
            assert (await D["pro_profiles"].find_one({"_id":profile["_id"]}))["credits"]==35
            await D["coupons"].update_one({"_id":snap["couponId"]},{"$set":{"paymentClaims."+key:5}})
            await fulfill_payment(D,t);await verify(t,5)
            for stage in range(1,9):
                snap=await coupon(1)
                t,e=await make(snap)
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
                await fulfill_payment(D,t,e)
                await verify(t,5)
                assert (await D["coupons"].find_one({"_id":snap["couponId"]}))["timesUsed"]==1
        finally:
            await client.drop_database(D.name)
            client.close()
    asyncio.run(exercise())

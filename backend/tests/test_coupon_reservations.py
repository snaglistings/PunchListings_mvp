"""Real Mongo isolated tests: checkout reservation capacity and provider-confirmed release."""
import asyncio
import os
import sys
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4
from datetime import datetime, UTC, timedelta
import pytest
from motor.motor_asyncio import AsyncIOMotorClient
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from coupon_ledger import snapshot_coupon,reserve_coupon,reservation_key,release_reservation
from payment_ledger import fulfill_payment,reconcile_reserved_checkouts,PaymentConflict

def test_checkout_reservations():
    async def run():
        name=os.environ["DB_NAME"]
        assert name.startswith("policy_staging_") and os.environ["CONFIRM_ISOLATED_STAGING"]=="true"
        assert os.environ["MONGO_URL"]==f"mongodb://127.0.0.1:42491/{name}"
        client=AsyncIOMotorClient(os.environ["MONGO_URL"])
        D=client[name+"_reservation_test"]
        try:
            code=uuid4().hex
            await D["coupons"].insert_one({"code":code,"percentOff":50,"maxUses":2,"timesUsed":0})
            base=await snapshot_coupon(D,code,10)
            ids=[uuid4().hex for _ in range(12)]
            results=await asyncio.gather(*(reserve_coupon(D,base,i) for i in ids),return_exceptions=True)
            winners=[i for i,r in zip(ids,results) if isinstance(r,str)]
            assert len(winners)==2
            assert all(isinstance(r,(str,ValueError)) for r in results)
            async def state():
                return await D["coupons"].find_one({"_id":base["couponId"]})
            assert (await state())["reservedCount"]==2
            await reserve_coupon(D,base,winners[0])
            assert (await state())["reservedCount"]==2
            async def fixture(i):
                snap={**base,"reservationKey":reservation_key(i)}
                t={"_id":i,"id":i,"sessionId":"cs_test_"+i,"proId":"p"+i,"userId":"u"+i,"packageId":"starter","credits":10,"amount":12,"amountCents":1200,"currency":"usd","liveMode":False,"fulfillmentVersion":1,"paymentStatus":"unpaid","fulfillmentState":"unverified","couponSnapshot":snap,"createdAt":datetime.now(UTC)}
                await D["payment_transactions"].insert_one(t)
                await D["pro_profiles"].insert_one({"id":t["proId"],"userId":t["userId"],"credits":20})
                e=SimpleNamespace(session_id=t["sessionId"],status="complete",payment_status="paid",amount_total=1200,currency="usd",livemode=False,mode="payment",metadata={"internalId":i,"proId":t["proId"],"userId":t["userId"],"packageId":"starter","credits":"10","couponReservation":snap["reservationKey"],"couponBonus":"5"})
                return t,e
            t,e=await fixture(winners[0])
            t2,e2=await fixture(winners[1])
            bad=SimpleNamespace(**vars(e));bad.metadata={**e.metadata,"couponBonus":"999"}
            with pytest.raises(PaymentConflict): await fulfill_payment(D,t,bad)
            await D["coupons"].update_one({"_id":base["couponId"]},{"$set":{"disabled":True,"expiresAt":datetime.now(UTC)-timedelta(days=1)}})
            await fulfill_payment(D,t,e)
            await fulfill_payment(D,t,e)
            assert (await state())["timesUsed"]==1 and (await state())["reservedCount"]==1
            assert (await D["pro_profiles"].find_one({"id":t["proId"]}))["credits"]==35
            assert await D["credits_transactions"].count_documents({"proId":t["proId"],"type":"promo"})==1
            async def pending(sid):
                assert sid==t2["sessionId"]
                return SimpleNamespace(**{**vars(e2),"payment_status":"unpaid"})
            await reconcile_reserved_checkouts(D,pending,False)
            assert (await state())["reservedCount"]==1
            await D["payment_transactions"].update_one({"_id":t2["_id"]},{"$unset":{"reservationNextCheckAt":1}})
            async def expired(sid):
                assert sid==t2["sessionId"]
                return SimpleNamespace(**{**vars(e2),"status":"expired","payment_status":"unpaid"})
            # Persist provider expiration, then lose acknowledgement of the atomic release.
            await D["payment_transactions"].update_one({"_id":t2["_id"]},{"$set":{"paymentStatus":"expired","providerExpiredAt":datetime.now(UTC)}})
            # A conflicting session or retained reservation bonus must not free capacity.
            duplicate=await D["payment_transactions"].insert_one({**t2,"_id":"duplicate_"+t2["_id"]})
            with pytest.raises(RuntimeError,match="Ambiguous reservation"):
                await release_reservation(D,t2)
            await D["payment_transactions"].delete_one({"_id":duplicate.inserted_id})
            path="checkoutReservations."+t2["couponSnapshot"]["reservationKey"]
            await D["coupons"].update_one({"_id":base["couponId"]},{"$set":{path+".bonus":999}})
            with pytest.raises(RuntimeError,match="requires reconciliation"):
                await release_reservation(D,t2)
            assert (await state())["reservedCount"]==1
            assert not (await D["payment_transactions"].find_one({"_id":t2["_id"]})).get("reservationReleased")
            await D["coupons"].update_one({"_id":base["couponId"]},{"$set":{path+".bonus":t2["couponSnapshot"]["bonus"]}})
            class LostRelease:
                def __getattr__(self,k): return getattr(D["coupons"],k)
                async def update_one(self,*a,**kw):
                    await D["coupons"].update_one(*a,**kw)
                    raise RuntimeError("lost release acknowledgement")
            class ReleaseWrapped:
                def __getitem__(self,k): return LostRelease() if k=="coupons" else D[k]
            with pytest.raises(RuntimeError): await release_reservation(ReleaseWrapped(),t2)
            assert (await state())["reservedCount"]==0
            await asyncio.gather(reconcile_reserved_checkouts(D,expired,False),reconcile_reserved_checkouts(D,expired,False))
            assert (await state())["reservedCount"]==0 and (await state())["timesUsed"]==1
            assert (await D["payment_transactions"].find_one({"_id":t2["_id"]}))["reservationReleased"]
            retained=(await state())["checkoutReservations"][t2["couponSnapshot"]["reservationKey"]]
            assert retained["state"]=="released" and retained["bonus"]==5 and retained["releasedAt"]
            await release_reservation(D,t2)
            assert (await state())["reservedCount"]==0
            assert (await D["pro_profiles"].find_one({"id":t2["proId"]}))["credits"]==20
            await D["coupons"].update_one({"_id":base["couponId"]},{"$set":{"disabled":False},"$unset":{"expiresAt":1}})
            i=uuid4().hex
            # Lose acknowledgement after the atomic reservation and replay the same intent.
            class Collection:
                def __getattr__(self,k): return getattr(D["coupons"],k)
                async def update_one(self,*a,**kw):
                    await D["coupons"].update_one(*a,**kw)
                    raise RuntimeError("lost reservation acknowledgement")
            class Wrapped:
                def __getitem__(self,k): return Collection() if k=="coupons" else D[k]
            with pytest.raises(RuntimeError): await reserve_coupon(Wrapped(),base,i)
            await reserve_coupon(D,base,i)
            assert (await state())["reservedCount"]==1
            t3,e3=await fixture(i)
            async def unknown(sid): raise RuntimeError("provider unavailable")
            await reconcile_reserved_checkouts(D,unknown,False)
            assert (await state())["reservedCount"]==1
            await D["payment_transactions"].update_one({"_id":t3["_id"]},{"$unset":{"reservationNextCheckAt":1}})
            async def paid(sid): return e3
            await reconcile_reserved_checkouts(D,paid,False)
            assert (await state())["timesUsed"]==2 and (await state())["reservedCount"]==0
            assert (await D["pro_profiles"].find_one({"id":t3["proId"]}))["credits"]==35
            # Independently exercise the complete provider-confirmed expiry transition.
            code2=uuid4().hex
            await D["coupons"].insert_one({"code":code2,"percentOff":50,"maxUses":1,"timesUsed":0})
            base=await snapshot_coupon(D,code2,10)
            i=uuid4().hex
            await reserve_coupon(D,base,i)
            t4,e4=await fixture(i)
            async def mismatch(sid):
                return SimpleNamespace(**{**vars(e4),"status":"expired","payment_status":"unpaid","amount_total":1})
            await reconcile_reserved_checkouts(D,mismatch,False)
            assert (await state())["reservedCount"]==1
            await D["payment_transactions"].update_one({"_id":t4["_id"]},{"$unset":{"reservationNextCheckAt":1}})
            async def expired4(sid):
                return SimpleNamespace(**{**vars(e4),"status":"expired","payment_status":"unpaid"})
            await asyncio.gather(reconcile_reserved_checkouts(D,expired4,False),reconcile_reserved_checkouts(D,expired4,False))
            assert (await state())["reservedCount"]==0 and (await state())["timesUsed"]==0
            assert (await D["payment_transactions"].find_one({"_id":t4["_id"]}))["reservationReleased"]
            assert (await D["pro_profiles"].find_one({"id":t4["proId"]}))["credits"]==20
        finally:
            await client.drop_database(D.name)
            client.close()
    asyncio.run(run())


def test_coupon_retained_history_capacity():
    from coupon_ledger import MAX_COUPON_HISTORY_UNITS,MAX_COUPON_HISTORY_BYTES
    async def run():
        name=os.environ["DB_NAME"]
        assert name.startswith("policy_staging_") and os.environ["CONFIRM_ISOLATED_STAGING"]=="true"
        assert os.environ["MONGO_URL"]==f"mongodb://127.0.0.1:42491/{name}"
        client=AsyncIOMotorClient(os.environ["MONGO_URL"])
        D=client[name+"_coupon_history_test"]
        try:
            now=datetime.now(UTC)
            history={reservation_key(str(i)):{"state":"released","bonus":5,"createdAt":now,"releasedAt":now} for i in range(MAX_COUPON_HISTORY_UNITS//2-1)}
            cid=(await D["coupons"].insert_one({"code":"HISTORY","percentOff":50,"maxUses":0,"timesUsed":0,"reservedCount":0,"checkoutReservations":history})).inserted_id
            snap=await snapshot_coupon(D,"HISTORY",10)
            results=await asyncio.gather(*(reserve_coupon(D,snap,"boundary-"+str(i)) for i in range(8)),return_exceptions=True)
            assert sum(isinstance(x,str) for x in results)==1
            winner=next("boundary-"+str(i) for i,x in enumerate(results) if isinstance(x,str))
            await reserve_coupon(D,snap,winner)
            row=await D["coupons"].find_one({"_id":cid})
            assert row["reservedCount"]==1 and len(row["checkoutReservations"])==len(history)+1
            for k,entry in history.items():
                assert row["checkoutReservations"][k]["state"]==entry["state"]
            # Existing holds can release even at the new-claim limit.
            t={"_id":winner,"id":winner,"sessionId":"cs_test_"+winner,"couponSnapshot":{**snap,"reservationKey":reservation_key(winner)},"paymentStatus":"expired","providerExpiredAt":now}
            await D["payment_transactions"].insert_one(t)
            await release_reservation(D,t);await release_reservation(D,t)
            row=await D["coupons"].find_one({"_id":cid})
            assert row["reservedCount"]==0 and len(row["checkoutReservations"])==len(history)+1
            with pytest.raises(ValueError):await reserve_coupon(D,snap,"new-after-release")
            # Byte guard is independent of number of markers.
            cid2=(await D["coupons"].insert_one({"code":"BYTES","percentOff":50,"maxUses":0,"timesUsed":0,"padding":"x"*MAX_COUPON_HISTORY_BYTES})).inserted_id
            snap2=await snapshot_coupon(D,"BYTES",10)
            with pytest.raises(ValueError):await reserve_coupon(D,snap2,"new-byte-claim")
            assert not (await D["coupons"].find_one({"_id":cid2},{"reservedCount":1})).get("reservedCount")
        finally:
            await client.drop_database(D.name);client.close()
    asyncio.run(run())

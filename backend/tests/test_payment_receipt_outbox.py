"""Disposable Mongo only. No payment provider or email provider calls."""
import asyncio
import os
import sys
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4
import pytest
from motor.motor_asyncio import AsyncIOMotorClient
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from payment_ledger import fulfill_payment, reconcile_payments
from payment_receipt_outbox import record_payment_receipt, ReceiptConflict

def test_receipt_intent_recovery():
    async def run():
        name=os.environ["DB_NAME"]
        assert name.startswith("policy_staging_") and os.environ["CONFIRM_ISOLATED_STAGING"]=="true"
        assert os.environ["MONGO_URL"]==f"mongodb://127.0.0.1:42491/{name}"
        client=AsyncIOMotorClient(os.environ["MONGO_URL"]); D=client[name+"_receipt_test"]
        try:
            key=uuid4().hex
            txn={"_id":key,"id":key,"sessionId":"cs_test_"+key,"proId":"p"+key,"userId":"u"+key,"packageId":"starter","credits":10,"amount":12.0,"amountCents":1200,"currency":"usd","liveMode":False,"fulfillmentVersion":1,"paymentStatus":"unpaid","fulfillmentState":"unverified"}
            await D["payment_transactions"].insert_one(txn)
            await D["pro_profiles"].insert_one({"id":txn["proId"],"userId":txn["userId"],"credits":20})
            with pytest.raises(ReceiptConflict): await record_payment_receipt(D,txn)
            assert await D["email_outbox"].count_documents({})==0
            evidence=SimpleNamespace(session_id=txn["sessionId"],status="complete",payment_status="paid",amount_total=1200,currency="usd",livemode=False,mode="payment",metadata={"internalId":key,"proId":txn["proId"],"userId":txn["userId"],"packageId":"starter","credits":"10"})
            await fulfill_payment(D,txn,evidence)
            assert await D["email_outbox"].count_documents({})==0
            completed=await D["payment_transactions"].find_one({"_id":key})
            assert completed["receiptIntentVersion"]==1
            # Simulate crash after durable outbox write and before its payment acknowledgement.
            class Payments:
                def __getattr__(self,k): return getattr(D["payment_transactions"],k)
                async def update_one(self,*a,**kw): raise RuntimeError("interrupted acknowledgement")
            class Interrupted:
                def __getitem__(self,k): return Payments() if k=="payment_transactions" else D[k]
            with pytest.raises(RuntimeError): await record_payment_receipt(Interrupted(),completed)
            assert await D["email_outbox"].count_documents({})==1
            assert "receiptOutboxRecordedAt" not in await D["payment_transactions"].find_one({"_id":key})
            await asyncio.gather(*(record_payment_receipt(D,completed) for _ in range(12)))
            await reconcile_payments(D)
            assert await D["email_outbox"].count_documents({})==1
            assert await D["credits_transactions"].count_documents({"proId":txn["proId"]})==1
            assert (await D["pro_profiles"].find_one({"id":txn["proId"]}))["credits"]==30
            final=await D["payment_transactions"].find_one({"_id":key})
            out=await D["email_outbox"].find_one({"_id":final["receiptOutboxId"]})
            assert out["userId"]==txn["userId"] and out["liveMode"] is False and out["status"]=="pending"
            duplicate={**completed,"_id":"duplicate"}
            await D["payment_transactions"].insert_one(duplicate)
            with pytest.raises(ReceiptConflict): await record_payment_receipt(D,completed)
            assert await D["email_outbox"].count_documents({})==1
            await D["payment_transactions"].delete_one({"_id":"duplicate"})
            # A historical completed payment without the new intent cannot be replayed.
            await D["payment_transactions"].update_one({"_id":key},{"$unset":{"receiptIntentVersion":1,"receiptOutboxRecordedAt":1}})
            with pytest.raises(ReceiptConflict): await record_payment_receipt(D,completed)
            await reconcile_payments(D)
            assert await D["email_outbox"].count_documents({})==1
        finally:
            await client.drop_database(D.name); client.close()
    asyncio.run(run())

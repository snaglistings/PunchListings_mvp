import hashlib
import json
import os
from datetime import datetime, UTC
from decimal import Decimal
from urllib.parse import urlsplit

def trusted_origin(requested):
    origin = os.environ.get("APP_ORIGIN", "").rstrip("/")
    p = urlsplit(origin)
    if p.scheme != "https" or not p.hostname or p.username or p.password or p.path or p.query or p.fragment or requested.rstrip("/") != origin:
        raise ValueError("invalid checkout origin")
    return origin

def live_mode():
    mode = os.environ.get("STRIPE_MODE")
    if mode not in ("test", "live"):
        raise ValueError("Stripe mode not configured")
    return mode == "live"

def verify_payment(order, status, live):
    if (status.session_id != order["sessionId"] or status.status != "complete"
        or status.payment_status != "paid" or status.mode != "payment"
        or status.livemode is not live or order.get("livemode") is not live
        or status.currency != "usd" or order.get("currency") != "usd"
        or status.amount_total != int(Decimal(str(order["amount"])) * 100)
        or status.metadata.get("internalId") != order["id"]
        or status.metadata.get("proId") != order["proId"]
        or type(order["credits"]) is not int or order["credits"] <= 0):
        raise ValueError("payment verification failed")

async def ensure_payment_indexes(D):
    await D["payment_transactions"].create_index("sessionId", unique=True, partialFilterExpression={"sessionId":{"$type":"string"}}, name="uniq_payment_session")
    await D["credits_transactions"].create_index("stripeSessionId", unique=True, partialFilterExpression={"stripeSessionId":{"$type":"string"}}, name="uniq_stripeSessionId")

async def settle(D, status, live):
    await ensure_payment_indexes(D)
    async def work(session):
        order = await D["payment_transactions"].find_one({"sessionId": status.session_id}, session=session)
        if not order:
            raise ValueError("unknown payment")
        verify_payment(order, status, live)
        if order.get("paymentStatus") == "paid":
            if order.get("settlementVersion") != 1:
                raise ValueError("legacy payment requires reconciliation")
            return
        now = datetime.now(UTC)
        pro = await D["pro_profiles"].find_one({"id": order["proId"], "userId": order["userId"]}, session=session)
        if not pro:
            raise ValueError("missing owner")
        result = await D["payment_transactions"].update_one({"_id": order["_id"], "paymentStatus": "unpaid"}, {"$set": {"paymentStatus": "paid", "status": "complete", "providerVerified": True, "settlementVersion": 1, "settledAt": now, "updatedAt": now}}, session=session)
        if result.modified_count != 1:
            raise ValueError("invalid settlement state")
        await D["credits_transactions"].insert_one({"_id": "stripe:"+status.session_id, "id": "stripe:"+status.session_id, "stripeSessionId": status.session_id, "proId": pro["id"], "amount": order["credits"], "cost": order["amount"], "type": "purchase", "status": "paid", "createdAt": now}, session=session)
        result = await D["pro_profiles"].update_one({"_id": pro["_id"]}, {"$inc": {"credits": order["credits"]}}, session=session)
        if result.modified_count != 1:
            raise ValueError("credit update failed")
        if os.environ.get("TRANSACTIONAL_EMAIL_ENABLED") == "true":
            name = "credit-purchase"
            key = hashlib.sha256(json.dumps([name,status.session_id,pro["userId"]], separators=(",",":"), ensure_ascii=False).encode()).hexdigest()
            await D["email_outbox"].update_one({"_id":key},{"$setOnInsert":{"name":name,"eventId":status.session_id,"userId":pro["userId"],"path":"/pro/wallet","status":"pending","attempts":0,"createdAt":now,"nextAt":now}},upsert=True,session=session)
    async with await D.client.start_session() as session:
        await session.with_transaction(work)

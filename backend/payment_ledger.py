"""Versioned, recoverable Stripe credit fulfillment."""
from datetime import datetime, UTC, timedelta
from hashlib import sha256
from pymongo.errors import DuplicateKeyError
from coupon_ledger import fulfill_coupon, release_reservation
from payment_receipt_outbox import reconcile_receipt_outbox

class PaymentConflict(Exception):
    pass

async def unique_payment_session(D, session_id):
    """Resolve provider session identity without choosing an arbitrary historical duplicate."""
    if not isinstance(session_id, str) or not session_id.strip():
        raise PaymentConflict("Invalid payment session")
    rows = await D["payment_transactions"].find({"sessionId": session_id}).limit(2).to_list(length=2)
    if len(rows) > 1:
        raise PaymentConflict("Ambiguous payment session")
    return rows[0] if rows else None


def validate_session_binding(txn, evidence):
    expected = {"internalId":txn["id"], "proId":txn["proId"], "packageId":txn["packageId"], "credits":str(txn["credits"]), "userId":txn["userId"]}
    snap=txn.get("couponSnapshot") or {}
    if snap.get("reservationKey"):
        expected.update({"couponReservation":snap["reservationKey"],"couponBonus":str(snap["bonus"])})
    if (txn.get("fulfillmentVersion") != 1 or evidence.session_id != txn["sessionId"]
        or evidence.amount_total != txn["amountCents"] or evidence.currency != txn["currency"]
        or evidence.livemode is not txn["liveMode"] or evidence.mode != "payment"
        or any((evidence.metadata or {}).get(k) != v for k,v in expected.items())):
        raise PaymentConflict("Payment evidence mismatch")

def validate_evidence(txn,evidence):
    validate_session_binding(txn,evidence)
    if evidence.status!="complete" or evidence.payment_status!="paid":
        raise PaymentConflict("Payment not complete")

async def reconcile_reserved_checkouts(D, retrieve, live_mode):
    """Provider-confirmed expiration only; uncertain/async payments remain held."""
    now=datetime.now(UTC)
    rows=await D["payment_transactions"].find({
      "fulfillmentVersion":1,"couponSnapshot.reservationKey":{"$exists":True},
      "liveMode":live_mode,"sessionId":{"$type":"string"},"reservationReleased":{"$ne":True},
      "paymentStatus":{"$in":["unpaid","expired"]},
      "$or":[{"reservationNextCheckAt":{"$exists":False}},{"reservationNextCheckAt":{"$lte":now}}]
    }).sort("createdAt",1).limit(25).to_list(length=25)
    for txn in rows:
        try:
            current = await unique_payment_session(D,txn["sessionId"])
            if not current or current["_id"] != txn["_id"]:
                raise PaymentConflict("Reservation session identity changed")
            txn = current
            if txn["paymentStatus"]=="expired" and txn.get("providerExpiredAt"):
                await release_reservation(D,txn)
                continue
            evidence=await retrieve(txn["sessionId"])
            validate_session_binding(txn,evidence)
            if evidence.status=="complete" and evidence.payment_status=="paid":
                await fulfill_payment(D,txn,evidence)
            elif evidence.status=="expired" and evidence.payment_status=="unpaid":
                await D["payment_transactions"].update_one({"_id":txn["_id"],"paymentStatus":"unpaid"},
                    {"$set":{"paymentStatus":"expired","status":"expired","providerExpiredAt":now}})
                await release_reservation(D,txn)
            else:
                await D["payment_transactions"].update_one({"_id":txn["_id"],"paymentStatus":"unpaid"},
                    {"$set":{"reservationNextCheckAt":now+timedelta(minutes=5)}})
        except Exception:
            await D["payment_transactions"].update_one({"_id":txn["_id"],"paymentStatus":{"$in":["unpaid","expired"]}},
                {"$set":{"reservationError":"reconciliation_required","reservationNextCheckAt":now+timedelta(minutes=5)}})

async def fulfill_payment(D, txn, evidence=None):
    payments = D["payment_transactions"]
    if txn.get("fulfillmentVersion") != 1:
        raise PaymentConflict("Legacy payment requires review")
    sid = txn["sessionId"]
    current = await unique_payment_session(D,sid)
    if not current or current["_id"] != txn["_id"]:
        raise PaymentConflict("Payment session identity changed")
    txn = current
    if evidence is not None:
        validate_evidence(txn,evidence)
        await payments.update_one({"_id":txn["_id"],"paymentStatus":"unpaid","fulfillmentVersion":1},
          {"$set":{"paymentStatus":"paid","verifiedAt":datetime.now(UTC),"fulfillmentState":"pending"}})
    current = await unique_payment_session(D,sid)
    if not current or current["_id"] != txn["_id"]:
        raise PaymentConflict("Payment session identity changed")
    txn = current
    if txn.get("paymentStatus")!="paid" or not txn.get("verifiedAt"):
        raise PaymentConflict("Payment not verified")
    if txn.get("fulfillmentState")=="completed":
        return txn
    key=sha256(sid.encode()).hexdigest()
    path="paymentGrants."+key
    q={"id":txn["proId"],"userId":txn["userId"]}
    profiles=D["pro_profiles"]
    if "grantProfileDocumentId" not in txn:
        candidates = await profiles.find(q, {"_id": 1}).limit(2).to_list(length=2)
        if len(candidates) != 1:
            raise PaymentConflict("Payment recipient requires reconciliation")
        await payments.update_one(
            {"_id": txn["_id"], "grantProfileDocumentId": {"$exists": False}},
            {"$set": {"grantProfileDocumentId": candidates[0]["_id"]}},
        )
        txn = await payments.find_one({"_id": txn["_id"]})
    candidates = await profiles.find(q, {"_id": 1}).limit(2).to_list(length=2)
    if len(candidates)!=1 or candidates[0]["_id"]!=txn["grantProfileDocumentId"]:
        raise PaymentConflict("Payment recipient requires reconciliation")
    q["_id"] = txn["grantProfileDocumentId"]
    # A durable receipt is evidence of an earlier grant, not permission to replay
    # an erased marker. Read receipt first, then current marker.
    receipts=await D["credits_transactions"].find({"$or":[{"_id":"stripe:"+key+":purchase"},{"stripeSessionId":sid}]}).limit(2).to_list(length=2)
    if receipts:
        retained=await profiles.find_one(q)
        if (len(receipts)!=1 or receipts[0]["_id"]!="stripe:"+key+":purchase"
            or receipts[0].get("proId")!=txn["proId"] or receipts[0].get("amount")!=txn["credits"]
            or receipts[0].get("stripeSessionId")!=sid or not retained or retained.get("paymentGrants",{}).get(key)!=txn["credits"]):
            raise PaymentConflict("Payment grant marker or receipt conflict; reconciliation required")
    else:
        await profiles.update_one({**q,path:{"$exists":False}},{"$inc":{"credits":txn["credits"]},"$set":{path:txn["credits"]}})
    row=await profiles.find_one(q)
    if not row or row.get("paymentGrants",{}).get(key)!=txn["credits"]:
        raise PaymentConflict("Grant requires reconciliation")
    ident="stripe:"+key+":purchase"
    doc={"id":ident,"proId":txn["proId"],"amount":txn["credits"],"type":"purchase","status":"paid","stripeSessionId":sid,"cost":txn["amount"],"packageId":txn["packageId"],"createdAt":txn["verifiedAt"]}
    try:
        await D["credits_transactions"].update_one({"_id":ident},{"$setOnInsert":doc},upsert=True)
    except DuplicateKeyError:
        pass
    existing=await D["credits_transactions"].find_one({"_id":ident})
    if not existing or any(existing.get(k)!=doc[k] for k in ("proId","amount","stripeSessionId")):
        raise PaymentConflict("Ledger conflict")
    bonus=await fulfill_coupon(D,txn,key)
    notice="stripe:"+key+":notice"
    try:
        await D["notifications"].update_one({"_id":notice},{"$setOnInsert":{"id":notice,"userId":txn["userId"],"type":"credit","title":"Payment credits added","body":f"{txn['credits']} credits added.","link":"/pro/wallet","read":False,"createdAt":txn["verifiedAt"]}},upsert=True)
    except DuplicateKeyError:
        pass
    notification=await D["notifications"].find_one({"_id":notice})
    if not notification or notification.get("userId")!=txn["userId"]:
        raise PaymentConflict("Notification conflict")
    await payments.update_one({"_id":txn["_id"],"fulfillmentState":"pending"},{"$set":{"fulfillmentState":"completed","status":"complete","receiptIntentVersion":1,"couponApplied":bool(bonus),"couponBonus":bonus,"updatedAt":datetime.now(UTC)},"$unset":{"lastError":1,"nextAttemptAt":1}})
    return await payments.find_one({"_id":txn["_id"]})

async def reconcile_payments(D):
    now=datetime.now(UTC)
    rows=await D["payment_transactions"].find({"fulfillmentVersion":1,"paymentStatus":"paid","fulfillmentState":"pending","$or":[{"nextAttemptAt":{"$exists":False}},{"nextAttemptAt":{"$lte":now}}]}).sort("verifiedAt",1).limit(25).to_list(length=25)
    for txn in rows:
        try:
            await fulfill_payment(D,txn)
        except Exception:
            await D["payment_transactions"].update_one({"_id":txn["_id"],"fulfillmentState":"pending"},{"$set":{"lastError":"reconciliation_required","nextAttemptAt":now+timedelta(minutes=5)},"$inc":{"attempts":1}})

    # Separate notification recovery from settlement; no provider call or new credit grant.
    await reconcile_receipt_outbox(D)

async def record_checkout_failure(D,txn,event,evidence):
    """Failure is observational; never overwrite a paid transaction or release uncertain capacity."""
    validate_session_binding(txn,evidence)
    if evidence.payment_status=="paid":
        return await fulfill_payment(D,txn,evidence)
    if evidence.payment_status!="unpaid":
        raise PaymentConflict("Unexpected unpaid status")
    expired=event.event_type=="checkout.session.expired"
    if evidence.status!=("expired" if expired else "complete"):
        raise PaymentConflict("Failure evidence mismatch")
    now=datetime.now(UTC)
    fields={"providerFailureEvent":event.event_id,"providerFailureAt":now,"status":"expired" if expired else "payment_failed"}
    if expired: fields.update({"paymentStatus":"expired","providerExpiredAt":now})
    await D["payment_transactions"].update_one({"_id":txn["_id"],"paymentStatus":"unpaid"},{"$set":fields})
    fresh=await D["payment_transactions"].find_one({"_id":txn["_id"]})
    if expired and fresh.get("paymentStatus")=="expired" and (fresh.get("couponSnapshot") or {}).get("reservationKey"):
        await release_reservation(D,fresh)
    return fresh

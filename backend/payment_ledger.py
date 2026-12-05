"""Versioned, recoverable Stripe credit fulfillment."""
from datetime import datetime, UTC, timedelta
from hashlib import sha256
from pymongo.errors import DuplicateKeyError
from coupon_ledger import fulfill_coupon

class PaymentConflict(Exception):
    pass

def validate_evidence(txn, evidence):
    expected = {"internalId":txn["id"], "proId":txn["proId"], "packageId":txn["packageId"], "credits":str(txn["credits"]), "userId":txn["userId"]}
    if (txn.get("fulfillmentVersion") != 1 or evidence.session_id != txn["sessionId"]
        or evidence.status != "complete" or evidence.payment_status != "paid"
        or evidence.amount_total != txn["amountCents"] or evidence.currency != txn["currency"]
        or evidence.livemode is not txn["liveMode"] or evidence.mode != "payment"
        or any((evidence.metadata or {}).get(k) != v for k,v in expected.items())):
        raise PaymentConflict("Payment evidence mismatch")

async def fulfill_payment(D, txn, evidence=None):
    payments = D["payment_transactions"]
    if txn.get("fulfillmentVersion") != 1:
        raise PaymentConflict("Legacy payment requires review")
    sid = txn["sessionId"]
    if evidence is not None:
        validate_evidence(txn,evidence)
        await payments.update_one({"_id":txn["_id"],"paymentStatus":"unpaid","fulfillmentVersion":1},
          {"$set":{"paymentStatus":"paid","verifiedAt":datetime.now(UTC),"fulfillmentState":"pending"}})
    txn = await payments.find_one({"_id":txn["_id"]})
    if txn.get("paymentStatus")!="paid" or not txn.get("verifiedAt"):
        raise PaymentConflict("Payment not verified")
    if txn.get("fulfillmentState")=="completed":
        return txn
    key=sha256(sid.encode()).hexdigest()
    path="paymentGrants."+key
    q={"id":txn["proId"],"userId":txn["userId"]}
    profiles=D["pro_profiles"]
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
    await D["notifications"].update_one({"_id":notice},{"$setOnInsert":{"id":notice,"userId":txn["userId"],"type":"credit","title":"Payment credits added","body":f"{txn['credits']} credits added.","link":"/pro/wallet","read":False,"createdAt":txn["verifiedAt"]}},upsert=True)
    await payments.update_one({"_id":txn["_id"],"fulfillmentState":"pending"},{"$set":{"fulfillmentState":"completed","status":"complete","couponApplied":bool(bonus),"couponBonus":bonus,"updatedAt":datetime.now(UTC)},"$unset":{"lastError":1,"nextAttemptAt":1}})
    return await payments.find_one({"_id":txn["_id"]})

async def reconcile_payments(D):
    now=datetime.now(UTC)
    rows=await D["payment_transactions"].find({"fulfillmentVersion":1,"paymentStatus":"paid","fulfillmentState":"pending","$or":[{"nextAttemptAt":{"$exists":False}},{"nextAttemptAt":{"$lte":now}}]}).sort("verifiedAt",1).limit(25).to_list(length=25)
    for txn in rows:
        try:
            await fulfill_payment(D,txn)
        except Exception:
            await D["payment_transactions"].update_one({"_id":txn["_id"],"fulfillmentState":"pending"},{"$set":{"lastError":"reconciliation_required","nextAttemptAt":now+timedelta(minutes=5)},"$inc":{"attempts":1}})

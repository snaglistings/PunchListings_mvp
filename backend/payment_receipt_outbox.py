"""Recoverable credit-purchase outbox intent from canonical Stripe fulfillment.
Only newly completed, versioned transactions are eligible. Never send email,
replay settlement, or modify a historical credit balance here.
"""
from datetime import datetime, UTC, timedelta
from hashlib import sha256
import json
from pymongo.errors import DuplicateKeyError

class ReceiptConflict(Exception):
    pass

def receipt_key(session_id, user_id):
    return sha256(json.dumps(["credit-purchase", session_id, user_id], ensure_ascii=False, separators=(",", ":")).encode()).hexdigest()

async def record_payment_receipt(D, candidate):
    payments = D["payment_transactions"]
    sid = candidate.get("sessionId")
    if not isinstance(sid, str) or not sid or len(sid)>255:
        raise ReceiptConflict("Invalid receipt session")
    rows = await payments.find({"sessionId":sid}).limit(2).to_list(length=2)
    if len(rows)!=1 or rows[0]["_id"]!=candidate["_id"]:
        raise ReceiptConflict("Ambiguous receipt payment")
    txn = rows[0]
    if (type(txn.get("receiptIntentVersion")) is not int or txn["receiptIntentVersion"]!=1
        or txn.get("fulfillmentVersion")!=1 or txn.get("fulfillmentState")!="completed"
        or txn.get("paymentStatus")!="paid" or txn.get("status")!="complete"
        or not isinstance(txn.get("verifiedAt"),datetime)
        or type(txn.get("credits")) is not int or txn["credits"]<=0
        or type(txn.get("amountCents")) is not int or txn["amountCents"]<=0
        or not isinstance(txn.get("liveMode"),bool)
        or not all(isinstance(txn.get(k),str) and txn[k] for k in ("userId","proId","packageId","currency"))
        or txn.get("grantProfileDocumentId") is None):
        raise ReceiptConflict("Receipt requires verified completed payment")
    key=sha256(sid.encode()).hexdigest()
    profiles=await D["pro_profiles"].find({"id":txn["proId"],"userId":txn["userId"]}).limit(2).to_list(length=2)
    if (len(profiles)!=1 or profiles[0]["_id"]!=txn["grantProfileDocumentId"]
        or (profiles[0].get("paymentGrants") or {}).get(key)!=txn["credits"]):
        raise ReceiptConflict("Receipt recipient or grant conflict")
    ledger=await D["credits_transactions"].find({"$or":[{"_id":"stripe:"+key+":purchase"},{"stripeSessionId":sid}]}).limit(2).to_list(length=2)
    if (len(ledger)!=1 or ledger[0]["_id"]!="stripe:"+key+":purchase"
        or any(ledger[0].get(k)!=v for k,v in {"proId":txn["proId"],"amount":txn["credits"],"stripeSessionId":sid,"type":"purchase","status":"paid","packageId":txn["packageId"]}.items())):
        raise ReceiptConflict("Receipt ledger conflict")
    ident=receipt_key(sid,txn["userId"])
    event={"name":"credit-purchase","eventId":sid,"userId":txn["userId"],"path":"/pro/wallet",
           "receiptVersion":1,"paymentDocumentId":txn["_id"],"profileDocumentId":txn["grantProfileDocumentId"],"liveMode":txn["liveMode"]}
    now=datetime.now(UTC)
    try:
        await D["email_outbox"].update_one({"_id":ident},{"$setOnInsert":{**event,"status":"pending","attempts":0,"createdAt":now,"nextAt":now}},upsert=True)
    except DuplicateKeyError:
        pass
    saved=await D["email_outbox"].find_one({"_id":ident})
    if not saved or any(saved.get(k)!=v for k,v in event.items()):
        raise ReceiptConflict("Outbox identity conflict")
    await payments.update_one({"_id":txn["_id"],"sessionId":sid,"receiptIntentVersion":1,"fulfillmentState":"completed"},
        {"$set":{"receiptOutboxId":ident,"receiptOutboxRecordedAt":now},"$unset":{"receiptOutboxError":1,"receiptOutboxNextAt":1}})
    return ident

async def reconcile_receipt_outbox(D):
    """Recover lost acknowledgements or interrupted handoff, without historical replay."""
    now=datetime.now(UTC)
    rows=await D["payment_transactions"].find({"receiptIntentVersion":1,"fulfillmentVersion":1,"fulfillmentState":"completed",
        "receiptOutboxRecordedAt":{"$exists":False},"$or":[{"receiptOutboxNextAt":{"$exists":False}},{"receiptOutboxNextAt":{"$lte":now}}]}).sort("verifiedAt",1).limit(25).to_list(length=25)
    for row in rows:
        try:
            await record_payment_receipt(D,row)
        except Exception:
            await D["payment_transactions"].update_one({"_id":row["_id"],"receiptIntentVersion":1,"receiptOutboxRecordedAt":{"$exists":False}},
                {"$set":{"receiptOutboxError":"reconciliation_required","receiptOutboxNextAt":now+timedelta(minutes=5)}})

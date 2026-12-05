"""Durable verified reversal review records; no speculative credit deductions."""
from datetime import datetime, UTC
from pymongo.errors import DuplicateKeyError
from payment_ledger import PaymentConflict

async def record_reversal(D,event,evidence):
    # A refund or dispute is not automatically a credit adjustment. Partial refunds,
    # spent credits and overlapping disputes need an approved accounting policy.
    if not event.event_id or evidence["objectId"]!=event.object_id or evidence["liveMode"] is not event.livemode:
        raise PaymentConflict("Reversal event mismatch")
    txn=await D["payment_transactions"].find_one({"sessionId":evidence["sessionId"]})
    if not txn or txn.get("fulfillmentVersion")!=1:
        raise PaymentConflict("Reversal requires payment reconciliation")
    expected={"internalId":txn["id"],"userId":txn["userId"],"proId":txn["proId"],"packageId":txn["packageId"],"credits":str(txn["credits"])}
    snap=txn.get("couponSnapshot") or {}
    if snap.get("reservationKey"):
        expected.update({"couponReservation":snap["reservationKey"],"couponBonus":str(snap["bonus"])})
    if (txn["liveMode"] is not evidence["liveMode"] or txn["currency"]!=evidence["currency"] or txn["amountCents"]!=evidence["originalAmount"]
        or type(evidence["amount"])!=int or not 0<=evidence["amount"]<=txn["amountCents"]
        or any(evidence["metadata"].get(k)!=v for k,v in expected.items())):
        raise PaymentConflict("Reversal evidence mismatch")
    ident=("live:" if event.livemode else "test:")+event.event_id
    doc={"eventId":event.event_id,"eventType":event.event_type,"objectId":evidence["objectId"],"kind":evidence["kind"],
        "chargeId":evidence["chargeId"],"intentId":evidence["intentId"],"sessionId":txn["sessionId"],"proId":txn["proId"],"userId":txn["userId"],
        "amountCents":evidence["amount"],"currency":evidence["currency"],"providerStatus":evidence["status"],"liveMode":event.livemode,
        "state":"review_required","createdAt":datetime.now(UTC)}
    records=D["payment_reversal_events"]
    try:
        await records.update_one({"_id":ident},{"$setOnInsert":doc},upsert=True)
    except DuplicateKeyError:
        pass
    row=await records.find_one({"_id":ident})
    if not row or any(row.get(k)!=doc[k] for k in ("eventId","eventType","objectId","sessionId","chargeId","intentId","proId","liveMode")):
        raise PaymentConflict("Reversal record conflict")
    return row

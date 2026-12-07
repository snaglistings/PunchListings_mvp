"""Durable verified reversal review records; no speculative credit deductions."""
from datetime import datetime, UTC, timedelta
from hashlib import sha256
from pymongo.errors import DuplicateKeyError
from bson import BSON

MAX_REVERSAL_PROFILE_BYTES=12*1024*1024
from payment_ledger import PaymentConflict, unique_payment_session

async def record_reversal(D,event,evidence):
    # Historical purchases are review-only. New policy-versioned purchases can settle.
    if not event.event_id or evidence["objectId"]!=event.object_id or evidence["liveMode"] is not event.livemode:
        raise PaymentConflict("Reversal event mismatch")
    txn=await unique_payment_session(D,evidence["sessionId"])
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
        "state":"review_required","settlementPolicyVersion":txn.get("reversalPolicyVersion"),"createdAt":datetime.now(UTC)}
    records=D["payment_reversal_events"]
    try:
        await records.update_one({"_id":ident},{"$setOnInsert":doc},upsert=True)
    except DuplicateKeyError:
        pass
    row=await records.find_one({"_id":ident})
    if not row or any(row.get(k)!=doc[k] for k in ("eventId","eventType","objectId","sessionId","chargeId","intentId","proId","liveMode")):
        raise PaymentConflict("Reversal record conflict")
    if txn.get("reversalPolicyVersion")==1:
        await settle_reversal(D,txn)
    return row

def rounded_credits(granted, cents, total):
    if type(granted)!=int or granted<0 or type(cents)!=int or type(total)!=int or not 0<=cents<=total or total<=0:
        raise PaymentConflict("Invalid settlement amounts")
    return (2*granted*cents+total)//(2*total)

def settlement_target(rows,total,base,bonus):
    """Cumulative half-up per grant. Never sum duplicate event deliveries."""
    refunds,disputes={},{}
    for r in rows:
        kind,status,oid,amount=r["kind"],r["providerStatus"],r["objectId"],r["amountCents"]
        if type(amount)!=int or not 0<=amount<=total:
            raise PaymentConflict("Invalid reversal amount")
        if kind=="refund":
            refunds.setdefault(oid,set()).add((status,amount))
        elif kind=="dispute":
            disputes.setdefault(oid,set()).add((status,amount))
    # Charge aggregate notifications are evidence only: individual succeeded
    # refund objects establish settlement and avoid pending-refund overcounting.
    refunded=0
    for states in refunds.values():
        successful={a for s,a in states if s=="succeeded"}
        if len(successful)>1 or (successful and any(s in ("failed","canceled") for s,a in states)):
            raise PaymentConflict("Conflicting refund evidence")
        refunded+=sum(successful)
    lost=0
    for states in disputes.values():
        if any(s=="won" for s,a in states):
            continue
        losses={a for s,a in states if s=="lost"}
        if len(losses)>1: raise PaymentConflict("Conflicting dispute evidence")
        lost+=sum(losses)
    if refunded>total or lost>total:
        raise PaymentConflict("Reversal exceeds original payment")
    # A refund and a lost dispute may cover the same money. Settle only the
    # proven lower bound, flag overlap for independent reconciliation.
    cents=max(refunded,lost)
    return rounded_credits(base,cents,total)+rounded_credits(bonus,cents,total), refunded, lost

async def _once(D,name,ident,doc,fields):
    c=D[name]
    try: await c.update_one({"_id":ident},{"$setOnInsert":doc},upsert=True)
    except DuplicateKeyError: pass
    row=await c.find_one({"_id":ident})
    if not row or any(row.get(k)!=doc[k] for k in fields):
        raise PaymentConflict("Settlement accounting conflict")

async def settle_reversal(D,txn):
    """CAS the profile balance and settlement journal together; replay journal to recover records."""
    txn=await D["payment_transactions"].find_one({"_id":txn["_id"]})
    if not txn or txn.get("reversalPolicyVersion")!=1 or txn.get("fulfillmentState")!="completed" or txn.get("paymentStatus")!="paid":
        return
    sid=txn["sessionId"]
    unique=await unique_payment_session(D,sid)
    if not unique or unique["_id"]!=txn["_id"]:
        raise PaymentConflict("Reversal session identity changed")
    key=sha256(sid.encode()).hexdigest()
    q={"id":txn["proId"],"userId":txn["userId"]}
    profiles=D["pro_profiles"]
    candidates=await profiles.find(q,{"_id":1}).limit(2).to_list(length=2)
    if len(candidates)!=1 or ("grantProfileDocumentId" in txn and txn["grantProfileDocumentId"]!=candidates[0]["_id"]):
        raise PaymentConflict("Reversal recipient requires reconciliation")
    q["_id"]=candidates[0]["_id"]
    path="reversalSettlements."+key
    events=D["payment_reversal_events"]
    for _ in range(30):
        p=await profiles.find_one(q)
        if not p or type(p.get("credits"))!=int or p["credits"]<0:
            raise PaymentConflict("Invalid settlement account")
        base,bonus=txn["credits"],txn.get("couponBonus",0)
        if p.get("paymentGrants",{}).get(key)!=base or (bonus and p.get("couponGrants",{}).get(key)!=bonus):
            raise PaymentConflict("Original grant not verified")
        old=p.get("reversalSettlements",{}).get(key)
        state=old or {"version":0,"target":0,"deducted":0,"liability":0,"journal":[]}
        journal=state.get("journal")
        if (not isinstance(journal,list) or type(state.get("version"))!=int or state["version"]!=len(journal)
            or any(not isinstance(entry,dict) or entry.get("version")!=n for n,entry in enumerate(journal,1))
            or (journal and (journal[-1].get("target")!=state.get("target") or journal[-1].get("liability")!=state.get("liability")))
            or (not journal and any(state.get(k)!=0 for k in ("target","deducted","liability")))):
            raise PaymentConflict("Reversal journal requires reconciliation")
        # Durable receipts from a version beyond the retained journal indicate
        # lost accounting evidence, not permission to deduct a second time.
        allowed=["reversal:"+key+":"+str(entry["version"]) for entry in journal]
        receipt=await D["credits_transactions"].find_one({"sessionId":sid,"type":"stripe_reversal","_id":{"$nin":allowed}},{"_id":1})
        if receipt:
            # Another worker may have advanced the journal since our read.
            latest=await profiles.find_one(q,{path:1})
            if latest and latest.get("reversalSettlements",{}).get(key)!=old:
                continue
            raise PaymentConflict("Reversal journal missing retained receipt evidence")
        # Complete every journal record before advancing; deterministic IDs
        # make lost acknowledgements and multiple workers harmless.
        for entry in state["journal"]:
            ident="reversal:"+key+":"+str(entry["version"])
            doc={"id":ident,"proId":txn["proId"],"sessionId":sid,"amount":entry["delta"],"type":"stripe_reversal","status":"paid","cost":0,"liabilityCredits":entry["liability"],"targetCredits":entry["target"],"createdAt":entry["at"]}
            await _once(D,"credits_transactions",ident,doc,("proId","sessionId","amount","liabilityCredits","targetCredits"))
            await _once(D,"audit_logs",ident+":audit",{"id":ident+":audit","action":"stripe.reversal_settlement","target":{"type":"pro","id":txn["proId"]},"before":{"credits":entry["before"]},"after":{"credits":entry["after"],"liability":entry["liability"]},"operationId":ident,"at":entry["at"]},("action","operationId"))
        rows=await events.find({"sessionId":sid,"settlementPolicyVersion":1}).limit(501).to_list(length=501)
        if len(rows)>500: raise PaymentConflict("Settlement evidence limit requires review")
        target,refunded,lost=settlement_target(rows,txn["amountCents"],base,bonus)
        # Metadata-only changes must be persisted even when the rounded
        # debit target is unchanged. Full state CAS prevents stale overlap data
        # from overwriting a newer financial or metadata settlement.
        guard={**q,"credits":p["credits"],path:{"$exists":False}} if old is None else {**q,"credits":p["credits"],path:old}
        metadata={"refundedCents":refunded,"lostDisputeCents":lost,"overlapReview":bool(refunded and lost)}
        if target==state["target"]:
            if old is None and not refunded and not lost:
                return
            if old is not None and all(state.get(k)==v for k,v in metadata.items()):
                return
            await profiles.update_one(guard,{"$set":{path:{**state,**metadata}}})
            continue
        if len(state["journal"])>=100: raise PaymentConflict("Settlement journal limit requires review")
        # Keep headroom for other retained accounting fields; never prune a journal.
        if len(BSON.encode(p))>=MAX_REVERSAL_PROFILE_BYTES:
            raise PaymentConflict("Settlement profile storage limit requires review")
        guard["$expr"]={"$lt":[{"$bsonSize":"$"*2+"ROOT"},MAX_REVERSAL_PROFILE_BYTES]}
        # Liability is not automatically collected from unrelated future grants.
        # On restoration cancel outstanding liability before returning actually deducted credits.
        change=target-state["target"]
        if change>0:
            debit=min(change,p["credits"])
            delta=-debit
            liability=state["liability"]+change-debit
        else:
            cancel=min(-change,state["liability"])
            liability=state["liability"]-cancel
            delta=-change-cancel
        deducted=state["deducted"]-delta
        if not 0<=deducted<=target or deducted+liability!=target:
            raise PaymentConflict("Settlement invariant violated")
        entry={"version":state["version"]+1,"target":target,"liability":liability,"delta":delta,"before":p["credits"],"after":p["credits"]+delta,"at":datetime.now(UTC)}
        new={"version":entry["version"],"target":target,"deducted":deducted,"liability":liability,"refundedCents":refunded,"lostDisputeCents":lost,"overlapReview":bool(refunded and lost),"journal":state["journal"]+[entry]}
        await profiles.update_one(guard,{"$inc":{"credits":delta},"$set":{path:new}})
    raise PaymentConflict("Concurrent settlement requires retry")

async def reconcile_reversals(D):
    # Only events observed for purchases created under the approved policy.
    # Historical events remain read-only. Keep review records visible.
    now=datetime.now(UTC)
    rows=await D["payment_reversal_events"].find({"settlementPolicyVersion":1,"settlementCheckedAt":{"$exists":False},"$or":[{"settlementNextAt":{"$exists":False}},{"settlementNextAt":{"$lte":now}}]}).sort("createdAt",1).limit(25).to_list(length=25)
    for row in rows:
        try:
            txn=await unique_payment_session(D,row["sessionId"])
            if not txn or txn.get("fulfillmentState")!="completed":
                await D["payment_reversal_events"].update_one({"_id":row["_id"],"settlementCheckedAt":{"$exists":False}},{"$set":{"settlementNextAt":now+timedelta(minutes=5),"settlementError":"payment_not_ready"}})
                continue
            await settle_reversal(D,txn)
            await D["payment_reversal_events"].update_one({"_id":row["_id"]},{"$set":{"settlementCheckedAt":datetime.now(UTC)},"$unset":{"settlementError":1,"settlementNextAt":1}})
        except Exception:
            # Persistent review evidence is retained for operator inspection.
            await D["payment_reversal_events"].update_one({"_id":row["_id"],"settlementCheckedAt":{"$exists":False}},{"$set":{"settlementError":"reconciliation_required","settlementNextAt":now+timedelta(minutes=5)}})

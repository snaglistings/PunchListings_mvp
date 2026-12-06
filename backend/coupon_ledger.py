"""Payment-bound coupon snapshot and recoverable capacity accounting."""
from datetime import datetime, UTC
from decimal import Decimal, ROUND_HALF_UP
from pymongo.errors import DuplicateKeyError

async def snapshot_coupon(D, code, credits):
    rows=await D["coupons"].find({"code":code}).limit(2).to_list(length=2)
    if len(rows)!=1:
        raise ValueError("Coupon unavailable")
    c=rows[0]
    expiry=c.get("expiresAt")
    if c.get("disabled") or c.get("appliesTo","credits") not in ("credits","all") or (expiry and expiry.replace(tzinfo=UTC)<=datetime.now(UTC)):
        raise ValueError("Coupon unavailable")
    maximum=c.get("maxUses",0)
    if type(maximum)!=int or maximum<0 or (maximum and c.get("timesUsed",0)+c.get("reservedCount",0)>=maximum):
        raise ValueError("Coupon exhausted or invalid")
    percent=Decimal(str(c.get("percentOff",0)))
    amount=Decimal(str(c.get("amountOff",0)))
    if not percent.is_finite() or not amount.is_finite() or not 0<=percent<=100 or not 0<=amount<=10000:
        raise ValueError("Invalid coupon")
    bonus=int((Decimal(credits)*percent/100 if percent else amount/Decimal("1.5")).quantize(Decimal("1"),rounding=ROUND_HALF_UP))
    if not 0<bonus<=10000:
        raise ValueError("Invalid coupon bonus")
    return {"couponId":c["_id"],"code":code,"bonus":bonus}

# Capacity is shared by older payment-time claims and new checkout reservations.
def capacity_filter():
    return {"$or":[{"maxUses":0},{"maxUses":{"$exists":False}},
        {"$expr":{"$lt":[{"$add":[{"$ifNull":["$timesUsed",0]},{"$ifNull":["$reservedCount",0]}]},"$maxUses"]}}]}

def reservation_key(intent_id):
    from hashlib import sha256
    return sha256(intent_id.encode()).hexdigest()

async def reserve_coupon(D, snap, intent_id):
    """One atomic claim per durable intent, before exposing a checkout URL."""
    key=reservation_key(intent_id)
    path="checkoutReservations."+key
    now=datetime.now(UTC)
    coupons=D["coupons"]
    await coupons.update_one({"_id":snap["couponId"],path:{"$exists":False},
      "disabled":{"$ne":True},"$and":[{"$or":[{"expiresAt":None},{"expiresAt":{"$gt":now}}]},capacity_filter()]},
      {"$inc":{"reservedCount":1},"$set":{path:{"state":"held","bonus":snap["bonus"],"createdAt":now}}})
    row=await coupons.find_one({"_id":snap["couponId"]})
    claim=(row or {}).get("checkoutReservations",{}).get(key)
    if not claim or claim.get("state")!="held" or claim.get("bonus")!=snap["bonus"]:
        raise ValueError("Coupon reservation unavailable")
    return key

async def consume_reservation(D, txn, key):
    snap=txn["couponSnapshot"]
    rid=reservation_key(txn["id"])
    if snap.get("reservationKey")!=rid:
        raise RuntimeError("Coupon reservation identity mismatch")
    path="checkoutReservations."+rid
    coupons=D["coupons"]
    # Atomically move one unit of capacity from reserved to redeemed.
    # A later coupon expiry/disable must not invalidate an existing paid reservation.
    await coupons.update_one({"_id":snap["couponId"],path+".state":"held",path+".bonus":snap["bonus"],
       "reservedCount":{"$gt":0},"paymentClaims."+key:{"$exists":False}},
       {"$inc":{"reservedCount":-1,"timesUsed":1},"$set":{path+".state":"consumed",path+".sessionKey":key,"paymentClaims."+key:snap["bonus"]}})
    row=await coupons.find_one({"_id":snap["couponId"]})
    claim=(row or {}).get("checkoutReservations",{}).get(rid,{})
    if claim.get("state")!="consumed" or claim.get("sessionKey")!=key or (row or {}).get("paymentClaims",{}).get(key)!=snap["bonus"]:
        raise RuntimeError("Coupon reservation requires reconciliation")
    return snap["bonus"]

async def release_reservation(D, txn):
    """Only a persisted terminal, unpaid provider outcome may free capacity."""
    fresh=await D["payment_transactions"].find_one({"_id":txn["_id"]})
    if not fresh or fresh.get("paymentStatus")!="expired" or not fresh.get("providerExpiredAt"):
        raise RuntimeError("No verified expiration")
    sid=fresh.get("sessionId")
    if not isinstance(sid,str) or not sid.strip():
        raise RuntimeError("Missing verified session")
    matches=await D["payment_transactions"].find({"sessionId":sid},{"_id":1}).limit(2).to_list(length=2)
    if len(matches)!=1 or matches[0]["_id"]!=fresh["_id"]:
        raise RuntimeError("Ambiguous reservation session")
    snap=fresh.get("couponSnapshot") or {}
    rid=reservation_key(fresh["id"])
    if snap.get("reservationKey")!=rid:
        raise RuntimeError("Coupon reservation identity mismatch")
    path="checkoutReservations."+rid
    coupons=D["coupons"]
    session_key=reservation_key(sid)
    payment_path="paymentClaims."+session_key
    await coupons.update_one({"_id":snap["couponId"],path+".state":"held",path+".bonus":snap["bonus"],
        payment_path:{"$exists":False},"reservedCount":{"$gt":0}},
        {"$inc":{"reservedCount":-1},"$set":{path+".state":"released",path+".releasedAt":datetime.now(UTC)}})
    row=await coupons.find_one({"_id":snap["couponId"]})
    marker=(row or {}).get("checkoutReservations",{}).get(rid,{})
    if (marker.get("state")!="released" or marker.get("bonus")!=snap["bonus"] or
        not marker.get("releasedAt") or marker.get("sessionKey") is not None or
        session_key in (row or {}).get("paymentClaims",{})):
        raise RuntimeError("Coupon release requires reconciliation")
    await D["payment_transactions"].update_one({"_id":fresh["_id"],"paymentStatus":"expired"},
        {"$set":{"reservationReleased":True,"updatedAt":datetime.now(UTC)},"$unset":{"reservationNextCheckAt":1,"reservationError":1}})

async def fulfill_coupon(D, txn, key):
    snap=txn.get("couponSnapshot")
    if not snap:
        return 0
    coupons=D["coupons"]
    path="paymentClaims."+key
    if snap.get("reservationKey"):
        bonus=await consume_reservation(D,txn,key)
    else:
        # Legacy checkouts still share capacity with outstanding reservations.
        await coupons.update_one({"_id":snap["couponId"],path:{"$exists":False},
          "disabled":{"$ne":True},
          "$and":[{"$or":[{"expiresAt":None},{"expiresAt":{"$gt":txn["verifiedAt"]}}]},capacity_filter()]},
          {"$inc":{"timesUsed":1},"$set":{path:snap["bonus"]}})
        c=await coupons.find_one({"_id":snap["couponId"]})
        bonus=(c or {}).get("paymentClaims",{}).get(key,0)
        if not bonus:
            return 0
    if bonus!=snap["bonus"]:
        raise RuntimeError("Coupon claim conflict")
    profiles=D["pro_profiles"]
    q={"id":txn["proId"],"userId":txn["userId"]}
    if "grantProfileDocumentId" in txn:
        q["_id"] = txn["grantProfileDocumentId"]
    mark="couponGrants."+key
    await profiles.update_one({**q,mark:{"$exists":False}},{"$inc":{"credits":bonus},"$set":{mark:bonus}})
    row=await profiles.find_one(q)
    if not row or row.get("couponGrants",{}).get(key)!=bonus:
        raise RuntimeError("Coupon grant incomplete")
    ident="stripe:"+key+":coupon"
    doc={"id":ident,"proId":txn["proId"],"amount":bonus,"type":"promo","status":"paid","couponCode":snap["code"],"paymentSessionId":txn["sessionId"],"cost":0,"createdAt":txn["verifiedAt"]}
    try:
        await D["credits_transactions"].update_one({"_id":ident},{"$setOnInsert":doc},upsert=True)
    except DuplicateKeyError:
        pass
    row=await D["credits_transactions"].find_one({"_id":ident})
    if not row or any(row.get(k)!=doc[k] for k in ("proId","amount","paymentSessionId")):
        raise RuntimeError("Coupon ledger conflict")
    return bonus

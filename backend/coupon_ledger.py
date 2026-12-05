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
    if type(maximum)!=int or maximum<0 or (maximum and c.get("timesUsed",0)>=maximum):
        raise ValueError("Coupon exhausted or invalid")
    percent=Decimal(str(c.get("percentOff",0)))
    amount=Decimal(str(c.get("amountOff",0)))
    if not percent.is_finite() or not amount.is_finite() or not 0<=percent<=100 or not 0<=amount<=10000:
        raise ValueError("Invalid coupon")
    bonus=int((Decimal(credits)*percent/100 if percent else amount/Decimal("1.5")).quantize(Decimal("1"),rounding=ROUND_HALF_UP))
    if not 0<bonus<=10000:
        raise ValueError("Invalid coupon bonus")
    return {"couponId":c["_id"],"code":code,"bonus":bonus}

async def fulfill_coupon(D, txn, key):
    snap=txn.get("couponSnapshot")
    if not snap:
        return 0
    coupons=D["coupons"]
    path="paymentClaims."+key
    # Decide eligibility atomically on the same coupon document as its capacity.
    # Disabled coupons reject new claims but never erase an existing reservation.
    await coupons.update_one({"_id":snap["couponId"],path:{"$exists":False},
      "disabled":{"$ne":True},
      "$and":[{"$or":[{"expiresAt":None},{"expiresAt":{"$gt":txn["verifiedAt"]}}]},
      {"$or":[{"maxUses":0},{"maxUses":{"$exists":False}},{"$expr":{"$lt":[{"$ifNull":["$timesUsed",0]},"$maxUses"]}}]}]},
      {"$inc":{"timesUsed":1},"$set":{path:snap["bonus"]}})
    c=await coupons.find_one({"_id":snap["couponId"]})
    bonus=(c or {}).get("paymentClaims",{}).get(key,0)
    if not bonus:
        return 0
    if bonus!=snap["bonus"]:
        raise RuntimeError("Coupon claim conflict")
    profiles=D["pro_profiles"]
    q={"id":txn["proId"],"userId":txn["userId"]}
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

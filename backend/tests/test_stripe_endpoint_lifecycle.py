"""Actual ASGI payment handlers, genuine local Stripe signatures, disposable Mongo, no provider calls."""
import asyncio, os, sys, json, time, hmac, hashlib
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4
import pytest
import httpx
import jwt
from motor.motor_asyncio import AsyncIOMotorClient
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))

def test_stripe_endpoint_lifecycle(monkeypatch):
    async def run():
        name=os.environ["DB_NAME"]
        assert name.startswith("policy_staging_") and os.environ["CONFIRM_ISOLATED_STAGING"]=="true"
        assert os.environ["MONGO_URL"]==f"mongodb://127.0.0.1:42491/{name}"
        import server
        from emergentintegrations.payments.stripe.checkout import StripeCheckout
        client=AsyncIOMotorClient(os.environ["MONGO_URL"])
        D=client[name+"_stripe_endpoint_test"]
        secret="whsec_isolated_"+uuid4().hex
        monkeypatch.setenv("STRIPE_API_KEY","sk_test_isolated")
        monkeypatch.setenv("STRIPE_WEBHOOK_SECRET",secret)
        monkeypatch.setenv("APP_ORIGIN","https://fixture.test")
        monkeypatch.setattr(server,"get_mongo",lambda:D)
        async def policy(headers): return None
        monkeypatch.setattr(server,"policy_session",policy)
        i=uuid4().hex
        t={"_id":i,"id":i,"sessionId":"cs_test_"+i,"proId":"p"+i,"userId":"u"+i,"packageId":"starter","credits":10,"amount":12,"amountCents":1200,"currency":"usd","liveMode":False,"fulfillmentVersion":1,"reversalPolicyVersion":1,"paymentStatus":"unpaid","fulfillmentState":"unverified"}
        md={"internalId":i,"userId":t["userId"],"proId":t["proId"],"packageId":"starter","credits":"10"}
        e=SimpleNamespace(session_id=t["sessionId"],status="complete",payment_status="unpaid",amount_total=1200,currency="usd",livemode=False,mode="payment",metadata=md)
        calls=[]
        async def retrieve(self,sid):
            calls.append(sid)
            assert sid==t["sessionId"]
            await asyncio.sleep(.001)
            return e
        monkeypatch.setattr(StripeCheckout,"get_checkout_status",retrieve)
        def auth(uid):
            return {"Authorization":"Bearer "+jwt.encode({"sub":uid,"role":"pro","type":"access"},os.environ["JWT_SECRET"],algorithm="HS256")}
        def signed(kind,payment_status="paid",event_id="evt_"+i,object_id=None,live=False):
            body=json.dumps({"id":event_id,"object":"event","type":kind,"livemode":live,"data":{"object":{"id":object_id or t["sessionId"],"object":"checkout.session","payment_status":payment_status,"metadata":md}}}).encode()
            ts=str(int(time.time()))
            sig=hmac.new(secret.encode(),ts.encode()+b"."+body,hashlib.sha256).hexdigest()
            return {"content":body,"headers":{"Stripe-Signature":"t="+ts+",v1="+sig,"Content-Type":"application/json"}}
        async def balance(): return (await D["pro_profiles"].find_one({"id":t["proId"]}))["credits"]
        try:
            await D['users'].insert_many([{'id':t['userId'],'role':'pro','tokenVersion':0},{'id':'other','role':'pro','tokenVersion':0}])
            await D["payment_transactions"].insert_one(t)
            legacy_profile = await D["pro_profiles"].insert_one(
                {"id": t["proId"], "userId": "legacy-other-owner", "credits": 87}
            )
            owner_profile = await D["pro_profiles"].insert_one({"id":t["proId"],"userId":t["userId"],"credits":20})
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=server.app),base_url="http://test") as h:
                poll="/api/credits/checkout/status/"+t["sessionId"]
                webhook="/api/webhook/stripe"
                # Staging refuses Stripe operations before any provider lookup.
                monkeypatch.setenv("APP_ENV","staging")
                assert (await h.get(poll,headers=auth(t["userId"]))).status_code==503
                assert not calls
                # The provider client is patched above, so exercise the handlers
                # in an explicitly provider-permitted mode.
                monkeypatch.setenv("APP_ENV","development")
                assert (await h.get(poll,headers=auth("other"))).status_code==404
                assert not calls
                dup_user=await D['users'].insert_one({'id':t['userId'],'role':'pro','tokenVersion':0})
                assert (await h.get(poll,headers=auth(t['userId']))).status_code==403
                assert not calls
                await D['users'].delete_one({'_id':dup_user.inserted_id})
                await D['users'].update_one({'id':t['userId']},{'$set':{'tokenVersion':1}})
                assert (await h.get(poll,headers=auth(t['userId']))).status_code==403
                assert not calls
                await D['users'].update_one({'id':t['userId']},{'$set':{'tokenVersion':0}})
                created=[]
                async def create(self, request):
                    created.append(request)
                    return SimpleNamespace(session_id="cs_test_new_"+i,url="https://fixture.test/checkout")
                monkeypatch.setattr(StripeCheckout,"create_checkout_session",create)
                checkout_body={"proId":t["proId"],"packageId":"starter","originUrl":"https://fixture.test"}
                assert (await h.post("/api/credits/checkout",json=checkout_body,headers=auth(t["userId"]))).status_code==503
                assert not created
                owner_status = await h.get(poll, headers=auth(t["userId"]))
                assert owner_status.status_code == 200
                assert owner_status.json()["balance"] == 20
                await D["pro_profiles"].delete_one({"_id": legacy_profile.inserted_id})
                new_checkout=await h.post("/api/credits/checkout",json=checkout_body,headers=auth(t["userId"]))
                assert new_checkout.status_code==200
                assert len(created)==1
                intent=await D["payment_transactions"].find_one({"sessionId":"cs_test_new_"+i})
                assert intent["grantProfileDocumentId"]==owner_profile.inserted_id
                await D["payment_transactions"].delete_one({"_id":intent["_id"]})
                duplicate_session=await D["payment_transactions"].insert_one({**t,"_id":"duplicate_"+i})
                before=len(calls)
                assert (await h.get(poll,headers=auth(t["userId"]))).status_code==503
                assert len(calls)==before
                assert (await h.post(webhook,**signed("checkout.session.async_payment_succeeded"))).status_code==503
                assert len(calls)==before
                await D["payment_transactions"].delete_one({"_id":duplicate_session.inserted_id})
                await D["payment_transactions"].update_one({"_id":i},{"$set":{"grantProfileDocumentId":legacy_profile.inserted_id}})
                assert (await h.get(poll,headers=auth(t["userId"]))).status_code==404
                assert len(calls)==before
                await D["payment_transactions"].update_one({"_id":i},{"$unset":{"grantProfileDocumentId":""}})
                assert (await h.post(webhook,content=b"{}")).status_code==400
                assert (await h.post(webhook,content=b"{}",headers={"Stripe-Signature":"t=1,v1=bad"})).status_code==400
                assert (await h.post(webhook,**signed("checkout.session.completed","unpaid",live=True))).status_code==400
                assert (await h.post(webhook,**signed("checkout.session.completed","unpaid"))).status_code==200
                assert (await h.get(poll,headers=auth(t["userId"]))).json()["paymentStatus"]=="pending"
                assert await balance()==20
                failed=signed("checkout.session.async_payment_failed","unpaid",event_id="evt_failed_"+i)
                assert all(r.status_code==200 for r in await asyncio.gather(*[h.post(webhook,**failed) for _ in range(8)]))
                assert (await h.get(poll,headers=auth(t["userId"]))).json()["status"]=="payment_failed"
                assert await balance()==20
                e.payment_status="paid"
                for key in md:
                    e.metadata={**md,key:"incorrect"}
                    assert (await h.get(poll,headers=auth(t["userId"]))).status_code==503
                    assert (await h.post(webhook,**signed("checkout.session.async_payment_succeeded"))).status_code==503
                    assert await balance()==20
                e.metadata=md
                duplicate = await D["pro_profiles"].insert_one(
                    {"id": t["proId"], "userId": t["userId"], "credits": 9}
                )
                before=len(calls)
                ambiguous = await h.get(poll, headers=auth(t["userId"]))
                assert len(calls)==before
                assert ambiguous.status_code == 503
                assert await D["credits_transactions"].count_documents({"proId": t["proId"]}) == 0
                assert sorted(await D["pro_profiles"].distinct("credits", {"id": t["proId"]})) == [9, 20]
                await D["pro_profiles"].delete_one({"_id": duplicate.inserted_id})
                responses=await asyncio.gather(*[h.post(webhook,**signed("checkout.session.async_payment_succeeded")) for _ in range(8)],*[h.get(poll,headers=auth(t["userId"])) for _ in range(8)])
                assert all(r.status_code==200 for r in responses),[r.status_code for r in responses]
                assert await balance()==30
                assert (await h.post(webhook,**failed)).status_code==200
                assert await balance()==30
                assert await D["credits_transactions"].count_documents({"proId":t["proId"]})==1
                assert await D["notifications"].count_documents({"userId":t["userId"]})==1
                async def reversal(self,event):
                    return {"objectId":event.object_id,"kind":"refund","chargeId":"ch_"+i,"intentId":"pi_"+i,"sessionId":t["sessionId"],"liveMode":False,"currency":"usd","originalAmount":1200,"amount":600,"status":"succeeded","metadata":md}
                monkeypatch.setattr(StripeCheckout,"get_reversal_evidence",reversal)
                args=signed("refund.updated",event_id="evt_refund_"+i,object_id="re_"+i)
                rs=await asyncio.gather(*[h.post(webhook,**args) for _ in range(8)])
                assert all(r.status_code==200 for r in rs)
                assert await D["payment_reversal_events"].count_documents({})==1
                assert await balance()==25
                assert await D["credits_transactions"].count_documents({"type":"stripe_reversal"})==1
        finally:
            await client.drop_database(D.name)
            client.close()
    asyncio.run(run())

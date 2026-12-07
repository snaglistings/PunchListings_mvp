from fastapi import FastAPI, Request
from fastapi.responses import Response, StreamingResponse
from starlette.middleware.cors import CORSMiddleware
from dotenv import load_dotenv
import os
import re
import httpx
import logging
import uuid
import json as _json
from pathlib import Path
from datetime import datetime, UTC
import jwt as pyjwt

from motor.motor_asyncio import AsyncIOMotorClient
from emergentintegrations.llm.chat import LlmChat, UserMessage
from emergentintegrations.payments.stripe.checkout import StripeCheckout, CheckoutSessionRequest
from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.cron import CronTrigger
from classify import SYSTEM_PROMPT, parse_llm_response
from policy_access import protected_native_route, policy_session, current_native_account
from urllib.parse import urlsplit
from payment_ledger import fulfill_payment, reconcile_payments, reconcile_reserved_checkouts, validate_session_binding, record_checkout_failure, PaymentConflict, unique_payment_session
from reversal_ledger import record_reversal, reconcile_reversals
from coupon_ledger import snapshot_coupon, reserve_coupon, reservation_key
from database_config import runtime_database_config, verify_readiness

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

app = FastAPI()
scheduler: AsyncIOScheduler | None = None

_cors_origins = os.environ.get('CORS_ORIGINS', '*').split(',')
# allow_credentials=True is incompatible with a wildcard origin — browsers
# silently reject it.  When origins is '*' (the default), disable credentials
# so the CORS preflight remains valid.
_allow_credentials = '*' not in _cors_origins

app.add_middleware(
    CORSMiddleware,
    allow_credentials=_allow_credentials,
    allow_origins=_cors_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

NEXTJS_URL = "http://localhost:3000"


@app.middleware("http")
async def enforce_native_authentication(request: Request, call_next):
    if protected_native_route(request.url.path, request.method):
        denied = await policy_session(request.headers)
        if denied:
            status, body = denied
            return Response(content=_json.dumps(body), status_code=status, media_type="application/json")
    return await call_next(request)

# ── MongoDB (async, shared client) ──────────────────────────────────────────
_mongo_client: AsyncIOMotorClient | None = None

_mongo_config = None
def get_mongo():
    global _mongo_client, _mongo_config
    c=runtime_database_config()
    if _mongo_config is not None and _mongo_config!=c:
        raise RuntimeError('Database configuration changed; restart required')
    if _mongo_client is None:
        _mongo_client=AsyncIOMotorClient(c['uri'],serverSelectionTimeoutMS=5000,connectTimeoutMS=5000)
        _mongo_config=c
    return _mongo_client[c['name']]

async def get_verified_mongo():
    D=get_mongo()
    if os.environ.get('APP_ENV') in ('staging','production'):
        await verify_readiness(D,runtime_database_config())
    return D

# ── Stripe credit packages (server-side only — never trust client amounts) ──
CREDIT_PACKAGES = {
    "starter": {"credits": 10,  "amount": 12.00,  "label": "Starter Pack  (10 credits)"},
    "basic":   {"credits": 25,  "amount": 27.50,  "label": "Basic Pack    (25 credits)"},
    "pro":     {"credits": 50,  "amount": 50.00,  "label": "Pro Pack      (50 credits)"},
    "power":   {"credits": 100, "amount": 90.00,  "label": "Power Pack   (100 credits)"},
}


def _get_jwt_payload(request: Request):
    """Extract and verify the JWT access token from Authorization header or cookie.

    Returns the decoded payload dict on success, or None if missing/invalid.
    """
    token: str | None = None
    auth_header = request.headers.get("authorization") or request.headers.get("Authorization")
    if auth_header and auth_header.startswith("Bearer "):
        token = auth_header[7:]
    if not token:
        cookie = request.headers.get("cookie", "")
        m = re.search(r'(?:^|;\s*)pl_access_token=([^;]+)', cookie)
        if m:
            token = m.group(1)
    if not token:
        return None
    secret = os.environ.get("JWT_SECRET", "")
    if not secret:
        return None
    try:
        payload = pyjwt.decode(token, secret, algorithms=["HS256"])
        return payload if payload.get("type") == "access" else None
    except Exception:
        return None


@app.post("/api/classify-job")
async def classify_job(request: Request):
    user = _get_jwt_payload(request)
    if not user:
        return Response(
            content='{"error":"authentication required"}',
            status_code=401,
            media_type="application/json",
        )
    try:
        if not await current_native_account(await get_verified_mongo(), user):
            return Response(content='{"error":"authentication required"}',status_code=401,media_type="application/json")
        body = await request.json()
        if not isinstance(body, dict) or not isinstance(body.get('description'), str) or len(body['description']) > 20000:
            return Response(content='{"error":"invalid description"}',status_code=400,media_type="application/json")
        description = body['description'].strip()
        if not description:
            return Response(
                content='{"error":"description required"}',
                status_code=400,
                media_type="application/json",
            )

        groq_key = os.environ.get("GROQ_API_KEY", "")
        if not groq_key:
            return Response(
                content=_json.dumps({"error": "AI classification is not configured. Please fill in your job details manually.", "retryable": False}),
                status_code=503,
                media_type="application/json",
            )
        chat = LlmChat(
            api_key=groq_key,
            session_id=str(uuid.uuid4()),
            system_message=SYSTEM_PROMPT,
        ).with_model("groq", os.environ.get("GROQ_CLASSIFICATION_MODEL", "openai/gpt-oss-20b"))

        raw = await chat.send_message(UserMessage(text=description))
        result = parse_llm_response(raw, fallback_description=description)
        result["ok"] = True

        return Response(
            content=_json.dumps(result),
            status_code=200,
            media_type="application/json",
        )
    except Exception as e:
        msg = str(e)
        logger.error(f"classify-job error: {msg}")
        msg_lower = msg.lower()
        if "budget has been exceeded" in msg_lower or "max budget" in msg_lower or "429" in msg or "rate_limit" in msg_lower:
            return Response(
                content=_json.dumps({"error": "AI service is briefly rate-limited. Please try again in a moment.", "retryable": True}),
                status_code=503,
                media_type="application/json",
            )
        if "insufficient_quota" in msg_lower or "quota" in msg_lower or "billing" in msg_lower:
            return Response(
                content=_json.dumps({"error": "AI classification is temporarily unavailable. Please fill in your job details manually.", "retryable": False}),
                status_code=503,
                media_type="application/json",
            )
        return Response(
            content=_json.dumps({"error": "AI classification failed. Please fill in your job details manually.", "retryable": False}),
            status_code=500,
            media_type="application/json",
        )


# ── Stripe: list packages ────────────────────────────────────────────────────
@app.get("/api/credits/packages")
async def list_packages():
    return Response(
        content=_json.dumps({"packages": [
            {"id": k, **{kk: vv for kk, vv in v.items()}} for k, v in CREDIT_PACKAGES.items()
        ]}),
        status_code=200,
        media_type="application/json",
    )


async def owned_payment_profile(D, pro_id, user_id, *, new_checkout=False):
    """Reject ambiguous recipients; preserve account-scoped legacy status access."""
    if not isinstance(pro_id, str) or not pro_id.strip() or not isinstance(user_id, str) or not user_id.strip():
        return None
    query = {"id": pro_id}
    if not new_checkout:
        query["userId"] = user_id
    rows = await D["pro_profiles"].find(query).limit(2).to_list(length=2)
    if len(rows) > 1:
        raise PaymentConflict("Ambiguous payment recipient")
    return rows[0] if rows and rows[0].get("userId") == user_id else None


async def owned_status_transaction(D, session_id, user_id):
    rows = await D["payment_transactions"].find({"sessionId": session_id}).limit(2).to_list(length=2)
    if len(rows) > 1:
        raise PaymentConflict("Ambiguous payment session")
    if not rows or rows[0].get("userId") != user_id:
        return None, None
    txn = rows[0]
    profile = await owned_payment_profile(D, txn.get("proId"), user_id)
    if not profile or ("grantProfileDocumentId" in txn and txn["grantProfileDocumentId"] != profile["_id"]):
        return None, None
    return txn, profile


# ── Stripe: create checkout session ─────────────────────────────────────────
@app.post("/api/credits/checkout")
async def create_checkout(request: Request):
    try:
        actor = _get_jwt_payload(request)
        if not actor or actor.get("role") != "pro":
            return Response(content='{"error":"professional account required"}', status_code=403, media_type="application/json")
        body = await request.json()
        if not isinstance(body, dict):
            return Response(content='{"error":"Invalid checkout request"}',status_code=400,media_type="application/json")
        package_id = body.get("packageId", "")
        pro_id = body.get("proId", "")
        origin_url = body.get("originUrl", "")
        raw_coupon = body.get("couponCode", "") or ""
        if not all(isinstance(v,str) and 0<len(v)<=2048 for v in (package_id,pro_id,origin_url)) or not isinstance(raw_coupon,str) or len(raw_coupon)>32:
            return Response(content='{"error":"Invalid checkout request"}',status_code=400,media_type="application/json")
        coupon_code = raw_coupon.strip().upper()

        D = (await get_verified_mongo())
        if not await current_native_account(D,actor,'pro'):
            return Response(content='{"error":"professional account required"}',status_code=403,media_type="application/json")
        profile = await owned_payment_profile(D, pro_id, actor["sub"], new_checkout=True)
        if not profile:
            return Response(content='{"error":"profile not owned by account"}', status_code=403, media_type="application/json")

        pkg = CREDIT_PACKAGES.get(package_id)
        if not pkg:
            return Response(
                content=_json.dumps({"error": f"Unknown package: {package_id}. Valid: {list(CREDIT_PACKAGES)}"}),
                status_code=400, media_type="application/json",
            )
        if not pro_id:
            return Response(content='{"error":"proId required"}', status_code=400, media_type="application/json")
        if not origin_url:
            return Response(content='{"error":"originUrl required"}', status_code=400, media_type="application/json")

        configured_origin = os.environ.get("APP_ORIGIN", "").rstrip("/")
        parsed = urlsplit(configured_origin)
        if not configured_origin or origin_url.rstrip("/") != configured_origin or parsed.scheme != "https" or not parsed.netloc or parsed.username or parsed.password or parsed.path or parsed.query or parsed.fragment:
            return Response(content='{"error":"trusted checkout origin required"}', status_code=400, media_type="application/json")
        origin_url = configured_origin
        coupon_snapshot = None
        if coupon_code:
            try:
                coupon_snapshot = await snapshot_coupon((await get_verified_mongo()),coupon_code,pkg["credits"])
            except (ValueError,ArithmeticError):
                return Response(content='{"error":"Coupon unavailable"}',status_code=400,media_type="application/json")
        stripe_key = os.environ.get("STRIPE_API_KEY", "")
        if not stripe_key.startswith(("sk_test_", "sk_live_")) or not os.environ.get("STRIPE_WEBHOOK_SECRET"):
            return Response(content='{"error":"Payment verification not configured"}',status_code=503,media_type="application/json")
        host_url = origin_url.rstrip("/") + "/"
        webhook_url = f"{str(request.base_url)}api/webhook/stripe"

        sc = StripeCheckout(api_key=stripe_key, webhook_url=webhook_url)
        success_url = f"{origin_url}/pro/wallet?session_id={{CHECKOUT_SESSION_ID}}"
        cancel_url  = f"{origin_url}/pro/wallet?cancelled=1"

        # Build payment methods. Cash App Pay is USD-only and requires US Stripe account.
        payment_methods = ["card"]
        if os.environ.get("STRIPE_ENABLE_CASHAPP", "0") == "1":
            payment_methods.append("cashapp")

        session_id = str(uuid.uuid4())
        if coupon_snapshot:
            coupon_snapshot["reservationKey"]=reservation_key(session_id)
        D=(await get_verified_mongo())
        # Persist intent before reserving capacity or contacting the provider.
        intent={
            "_id":session_id,"id":session_id,"proId":pro_id,"packageId":package_id,
            "credits":pkg["credits"],"amount":pkg["amount"],"currency":"usd",
            "status":"preparing","paymentStatus":"unpaid","couponCode":coupon_code or None,
            "couponSnapshot":coupon_snapshot,"userId":actor["sub"],
            "grantProfileDocumentId":profile["_id"],
            "amountCents":round(pkg["amount"]*100),"liveMode":stripe_key.startswith("sk_live_"),
            "fulfillmentVersion":1,"reversalPolicyVersion":1,"fulfillmentState":"unverified","couponApplied":False,
            "createdAt":datetime.now(UTC),"updatedAt":datetime.now(UTC),
        }
        await D["payment_transactions"].insert_one(intent)
        if coupon_snapshot:
            try:
                await reserve_coupon(D,coupon_snapshot,session_id)
            except ValueError:
                await D["payment_transactions"].update_one({"_id":session_id},{"$set":{"status":"reservation_rejected"}})
                return Response(content='{"error":"Coupon capacity unavailable"}',status_code=409,media_type="application/json")
        await D["payment_transactions"].update_one({"_id":session_id},{"$set":{"status":"creating_session"}})
        checkout_req = CheckoutSessionRequest(
            amount=float(pkg["amount"]),
            currency="usd",
            success_url=success_url,
            cancel_url=cancel_url,
            payment_methods=payment_methods,
            metadata={
                "proId": pro_id,
                "packageId": package_id,
                "credits": str(pkg["credits"]),
                "internalId": session_id,
                "userId": actor["sub"],
                **({"couponReservation":coupon_snapshot["reservationKey"],"couponBonus":str(coupon_snapshot["bonus"])} if coupon_snapshot else {}),
            },
            idempotency_key="checkout-"+session_id,
        )
        session = await sc.create_checkout_session(checkout_req)

        # Never expose a session URL before its durable binding is acknowledged.
        result=await D["payment_transactions"].update_one({"_id":session_id,"status":"creating_session"},
            {"$set":{"sessionId":session.session_id,"status":"pending","updatedAt":datetime.now(UTC)}})
        if result.matched_count!=1:
            raise RuntimeError("Checkout binding incomplete")

        return Response(
            content=_json.dumps({"ok": True, "url": session.url, "sessionId": session.session_id}),
            status_code=200,
            media_type="application/json",
        )
    except Exception as e:
        logger.warning("checkout incomplete: %s",type(e).__name__)
        return Response(content='{"error":"Checkout unavailable; contact support if a payment was attempted"}',status_code=503,media_type="application/json")


# ── Stripe: poll checkout status ─────────────────────────────────────────────
@app.get("/api/credits/checkout/status/{session_id}")
async def checkout_status(request: Request, session_id: str):
    try:
        actor = _get_jwt_payload(request)
        if not actor or actor.get("role") != "pro":
            return Response(content='{"error":"professional account required"}', status_code=403, media_type="application/json")
        D = (await get_verified_mongo())
        if not await current_native_account(D,actor,'pro'):
            return Response(content='{"error":"professional account required"}',status_code=403,media_type="application/json")
        txn, profile = await owned_status_transaction(D, session_id, actor["sub"])
        if not txn:
            return Response(content='{"error":"transaction not found"}', status_code=404, media_type="application/json")
        stripe_key = os.environ.get("STRIPE_API_KEY", "")
        sc = StripeCheckout(api_key=stripe_key, webhook_url="")
        status = await sc.get_checkout_status(session_id)
        validate_session_binding(txn,status)

        D = (await get_verified_mongo())
        if not await current_native_account(D,actor,'pro'):
            return Response(content='{"error":"professional account required"}',status_code=403,media_type="application/json")
        fresh, current_profile = await owned_status_transaction(D, session_id, actor["sub"])
        if not fresh or fresh["_id"] != txn["_id"] or current_profile["_id"] != profile["_id"]:
            return Response(content=_json.dumps({"error": "transaction not found"}), status_code=404, media_type="application/json")
        txn = fresh
        validate_session_binding(txn, status)

        if status.payment_status == "paid":
            # Bind legacy intents only after provider evidence validation, before settlement.
            await D["payment_transactions"].update_one(
                {"_id":txn["_id"],"sessionId":session_id,"proId":txn["proId"],"userId":actor["sub"],"grantProfileDocumentId":{"$exists":False}},
                {"$set":{"grantProfileDocumentId":profile["_id"]}},
            )
            bound = await D["payment_transactions"].find_one({"_id":txn["_id"],"sessionId":session_id,"proId":txn["proId"],"userId":actor["sub"],"grantProfileDocumentId":profile["_id"]})
            if not bound:
                raise PaymentConflict("Payment recipient changed")
            txn = await fulfill_payment(D, bound, status)

        owner = {"_id": profile["_id"], "id": txn["proId"], "userId": actor["sub"]}
        if "grantProfileDocumentId" in txn and txn["grantProfileDocumentId"] != owner["_id"]:
            raise PaymentConflict("Payment recipient changed")
        txn = await D["payment_transactions"].find_one(
            {"_id": txn["_id"], "sessionId": session_id, "proId": owner["id"], "userId": owner["userId"]},
            {"_id": 0, "grantProfileDocumentId": 0},
        )
        pro = await D["pro_profiles"].find_one(owner, {"credits": 1})
        if txn is None or pro is None:
            return Response(content='{"error":"transaction not found"}', status_code=404, media_type="application/json")

        return Response(
            content=_json.dumps({
                "ok": True,
                "status": "payment_failed" if txn and txn.get("paymentStatus")=="unpaid" and txn.get("status")=="payment_failed" else status.status,
                "paymentStatus": "paid" if txn and txn.get("fulfillmentState")=="completed" else "pending",
                "transaction": {k: str(v) if not isinstance(v, (str, int, float, bool, type(None))) else v for k, v in (txn or {}).items()},
                "balance": pro.get("credits", 0) if pro else 0,
            }, default=str),
            status_code=200,
            media_type="application/json",
        )
    except Exception as e:
        logger.warning("checkout status unavailable: %s",type(e).__name__)
        return Response(content='{"error":"Payment status unavailable"}',status_code=503,media_type="application/json")


# ── Stripe: webhook ───────────────────────────────────────────────────────────
@app.post("/api/webhook/stripe")
async def stripe_webhook(request: Request):
    """Authenticate provider events and route to durable payment/reversal accounting."""
    try:
        stripe_key = os.environ.get("STRIPE_API_KEY", "")
        webhook_secret = os.environ.get("STRIPE_WEBHOOK_SECRET", "") or None
        if not webhook_secret or not stripe_key.startswith(("sk_test_","sk_live_")):
            return Response(content='{"error":"Webhook verification unavailable"}', status_code=503, media_type="application/json")

        sc = StripeCheckout(api_key=stripe_key, webhook_secret=webhook_secret, webhook_url="")
        body = await request.body()
        sig = request.headers.get("Stripe-Signature", "")
        if not sig:
            return Response(content='{"error":"signature required"}', status_code=400, media_type="application/json")

        try:
            event = await sc.handle_webhook(body, sig)
        except Exception as ve:
            # Includes stripe.error.SignatureVerificationError from construct_event
            logger.warning("webhook signature/parse error: %s",type(ve).__name__)
            return Response(content='{"error":"signature verification failed"}',
                            status_code=400, media_type="application/json")

        if event and event.livemode != stripe_key.startswith("sk_live_"):
            return Response(content='{"error":"Provider mode mismatch"}',status_code=400,media_type="application/json")
        if event and event.object_id:
            await record_reversal((await get_verified_mongo()),event,await sc.get_reversal_evidence(event))
        elif event and event.event_type in ("checkout.session.async_payment_failed","checkout.session.expired"):
            D=(await get_verified_mongo())
            txn=await unique_payment_session(D,event.session_id)
            if not txn: raise PaymentConflict("Unknown payment session")
            await record_checkout_failure(D,txn,event,await sc.get_checkout_status(event.session_id))
        elif event and event.payment_status == "paid":
            D = (await get_verified_mongo())
            txn = await unique_payment_session(D,event.session_id)
            if not txn:
                return Response(content='{"error":"Unknown payment session"}',status_code=503,media_type="application/json")
            await fulfill_payment(D,txn,await sc.get_checkout_status(event.session_id))

        return Response(content='{"ok":true}', status_code=200, media_type="application/json")
    except Exception as e:
        logger.warning("webhook fulfillment incomplete: %s",type(e).__name__)
        return Response(content='{"error":"Payment fulfillment pending"}', status_code=503, media_type="application/json")


def _is_sse_request(request: Request, path: str) -> bool:
    """Detect Server-Sent Events requests that need streaming proxy."""
    accept = request.headers.get("accept", "")
    return path.endswith("/stream") or "text/event-stream" in accept


# ── Startup: indexes + weekly Pro Spotlight scheduler ────────────────────────
async def _refresh_spotlight_via_nextjs():
    """Calls the Next.js POST /api/pro/spotlight to regenerate weekly winners."""
    secret = os.environ.get("SPOTLIGHT_SCHEDULER_SECRET", "")
    if len(secret) < 32:
        logger.warning("Weekly spotlight refresh disabled: scheduler secret not configured")
        return
    try:
        async with httpx.AsyncClient(timeout=60) as client:
            r = await client.post(f"{NEXTJS_URL}/api/pro/spotlight", headers={"Authorization": "Bearer " + secret})
            logger.info(f"weekly spotlight refresh status={r.status_code}")
    except Exception as e:
        logger.error(f"weekly spotlight refresh failed: {e}")


@app.on_event("startup")
async def _startup_indexes_and_cron():
    global scheduler
    try:
        D = (await get_verified_mongo())
        # Managed targets must already be qualified; never auto-create indexes.
        if os.environ.get('APP_ENV') not in ('staging','production'):
            await D["credits_transactions"].create_index(
                "stripeSessionId",unique=True,
                partialFilterExpression={"stripeSessionId":{"$type":"string"}},
                name="uniq_stripeSessionId",
            )
    except Exception:
        if os.environ.get('APP_ENV') in ('staging','production'):
            raise RuntimeError('Managed database readiness refused startup')
        logger.warning("Disposable/local database initialization unavailable")

    try:
        day = os.environ.get("SPOTLIGHT_CRON_DAY", "mon")
        hour = int(os.environ.get("SPOTLIGHT_CRON_HOUR", "3"))
        scheduler = AsyncIOScheduler(timezone="UTC")
        scheduler.add_job(
            _refresh_spotlight_via_nextjs,
            CronTrigger(day_of_week=day, hour=hour, minute=0),
            id="weekly_spotlight",
            replace_existing=True,
            misfire_grace_time=3600,
        )
        async def recover_payment_grants():
            await reconcile_payments((await get_verified_mongo()))
            await reconcile_reversals((await get_verified_mongo()))
            key=os.environ.get("STRIPE_API_KEY","")
            if key.startswith(("sk_test_","sk_live_")) and os.environ.get("STRIPE_WEBHOOK_SECRET"):
                provider=StripeCheckout(api_key=key)
                await reconcile_reserved_checkouts((await get_verified_mongo()),provider.get_checkout_status,key.startswith("sk_live_"))
        scheduler.add_job(recover_payment_grants, "interval", seconds=60, id="payment-recovery", max_instances=1, coalesce=True, replace_existing=True)
        scheduler.start()
        logger.info(f"weekly spotlight cron scheduled: {day} {hour:02d}:00 UTC")
    except Exception as e:
        logger.error(f"scheduler startup failed: {e}")


@app.on_event("shutdown")
async def _shutdown_scheduler():
    global scheduler
    if scheduler:
        try:
            scheduler.shutdown(wait=False)
        except Exception:
            pass


@app.api_route("/api/{path:path}", methods=["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"])
async def proxy_to_nextjs(request: Request, path: str):
    url = f"{NEXTJS_URL}/api/{path}"
    params = dict(request.query_params)
    headers = {k: v for k, v in request.headers.items() if k.lower() not in ("host", "content-length")}
    body = await request.body()

    # SSE / streaming path: use long timeout + StreamingResponse
    if _is_sse_request(request, path):
        async def event_stream():
            try:
                async with httpx.AsyncClient(timeout=None) as client:
                    async with client.stream(
                        method=request.method,
                        url=url,
                        params=params,
                        headers=headers,
                        content=body,
                    ) as resp:
                        async for chunk in resp.aiter_bytes():
                            if chunk:
                                yield chunk
            except Exception as exc:
                logger.warning(f"SSE proxy error for {path}: {exc}")
        return StreamingResponse(
            event_stream(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache, no-transform",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
            },
        )

    # Normal (non-streaming) proxy
    async with httpx.AsyncClient(timeout=30) as client:
        resp = await client.request(
            method=request.method,
            url=url,
            params=params,
            headers=headers,
            content=body,
        )
    return Response(
        content=resp.content,
        status_code=resp.status_code,
        headers=dict(resp.headers),
    )

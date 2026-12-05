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
from policy_access import protected_native_route, policy_session
from urllib.parse import urlsplit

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
async def enforce_native_policy_acceptance(request: Request, call_next):
    if protected_native_route(request.url.path, request.method):
        denied = await policy_session(request.headers)
        if denied:
            status, body = denied
            return Response(content=_json.dumps(body), status_code=status, media_type="application/json")
    return await call_next(request)

# ── MongoDB (async, shared client) ──────────────────────────────────────────
_mongo_client: AsyncIOMotorClient | None = None

def get_mongo():
    """Return the shared MongoDB database handle.

    Lazily constructs the Motor client on first use. The local `client`
    variable guarantees the analyser sees a non-Optional value on the return
    line — even though `_mongo_client` is module-global, type checkers cannot
    always narrow Optional[X] through the `global` keyword.
    """
    global _mongo_client
    client = _mongo_client
    if client is None:
        mongo_url = os.environ.get("MONGO_URL")
        if not mongo_url:
            raise RuntimeError("MONGO_URL is not set in the environment")
        client = AsyncIOMotorClient(mongo_url)
        _mongo_client = client
    return client[os.environ.get("DB_NAME", "punchlistings")]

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
        body = await request.json()
        description = (body.get("description") or "").strip()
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


# ── Stripe: create checkout session ─────────────────────────────────────────
@app.post("/api/credits/checkout")
async def create_checkout(request: Request):
    try:
        actor = _get_jwt_payload(request)
        if not actor or actor.get("role") != "pro":
            return Response(content='{"error":"professional account required"}', status_code=403, media_type="application/json")
        body = await request.json()
        package_id = body.get("packageId", "")
        pro_id = body.get("proId", "")
        origin_url = body.get("originUrl", "")
        coupon_code = str(body.get("couponCode", "") or "").strip().upper()

        profile = await get_mongo()["pro_profiles"].find_one({"id": pro_id, "userId": actor["sub"]})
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
        if coupon_code:
            return Response(content='{"error":"Coupon fulfillment temporarily unavailable"}', status_code=503, media_type="application/json")
        stripe_key = os.environ.get("STRIPE_API_KEY", "")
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
            },
        )
        session = await sc.create_checkout_session(checkout_req)

        # Record pending transaction
        D = get_mongo()
        await D["payment_transactions"].insert_one({
            "id": session_id,
            "sessionId": session.session_id,
            "proId": pro_id,
            "packageId": package_id,
            "credits": pkg["credits"],
            "amount": pkg["amount"],
            "currency": "usd",
            "status": "pending",
            "paymentStatus": "unpaid",
            "couponCode": coupon_code or None,
            "couponApplied": False,
            "createdAt": datetime.now(UTC),
            "updatedAt": datetime.now(UTC),
        })

        return Response(
            content=_json.dumps({"ok": True, "url": session.url, "sessionId": session.session_id}),
            status_code=200,
            media_type="application/json",
        )
    except Exception as e:
        logger.error(f"checkout error: {e}")
        return Response(content=_json.dumps({"error": str(e)}), status_code=500, media_type="application/json")


# ── Stripe: poll checkout status ─────────────────────────────────────────────
@app.get("/api/credits/checkout/status/{session_id}")
async def checkout_status(request: Request, session_id: str):
    try:
        actor = _get_jwt_payload(request)
        if not actor or actor.get("role") != "pro":
            return Response(content='{"error":"professional account required"}', status_code=403, media_type="application/json")
        D = get_mongo()
        txn = await D["payment_transactions"].find_one({"sessionId": session_id})
        if not txn or not await D["pro_profiles"].find_one({"id": txn["proId"], "userId": actor["sub"]}):
            return Response(content='{"error":"transaction not found"}', status_code=404, media_type="application/json")
        stripe_key = os.environ.get("STRIPE_API_KEY", "")
        sc = StripeCheckout(api_key=stripe_key, webhook_url="")
        status = await sc.get_checkout_status(session_id)

        D = get_mongo()
        txn = await D["payment_transactions"].find_one({"sessionId": session_id})
        if not txn:
            return Response(content=_json.dumps({"error": "transaction not found"}), status_code=404, media_type="application/json")

        already_credited = txn.get("paymentStatus") == "paid"

        if status.payment_status == "paid" and not already_credited:
            pro_id = txn["proId"]
            credits = txn["credits"]

            result = await D["payment_transactions"].update_one(
                {"sessionId": session_id, "paymentStatus": {"$ne": "paid"}},
                {"$set": {"status": "complete", "paymentStatus": "paid", "updatedAt": datetime.now(UTC)}},
            )
            if result.modified_count == 1:
                try:
                    await D["credits_transactions"].insert_one({
                        "id": str(uuid.uuid4()),
                        "proId": pro_id,
                        "amount": credits,
                        "type": "purchase",
                        "cost": txn["amount"],
                        "packageId": txn["packageId"],
                        "stripeSessionId": session_id,
                        "status": "paid",
                        "source": "status_poll",
                        "createdAt": datetime.now(UTC),
                    })
                    await D["pro_profiles"].update_one({"id": pro_id}, {"$inc": {"credits": credits}})
                    logger.info(f"status_poll credited {credits} to pro={pro_id} session={session_id}")
                except Exception as dup:
                    logger.info(f"status_poll duplicate credit suppressed for session={session_id}: {dup}")
                pro = await D["pro_profiles"].find_one({"id": pro_id})
                if pro:
                    await D["notifications"].insert_one({
                        "id": str(uuid.uuid4()),
                        "userId": pro["userId"],
                        "type": "credit",
                        "title": f"{credits} credits added",
                        "body": f"Payment confirmed — {credits} credits ({txn['packageId']} pack, ${txn['amount']:.2f}) added to your wallet.",
                        "link": "/pro/wallet",
                        "read": False,
                        "createdAt": datetime.now(UTC),
                    })

        txn = await D["payment_transactions"].find_one({"sessionId": session_id}, {"_id": 0})
        pro = await D["pro_profiles"].find_one({"id": txn["proId"]}, {"_id": 0, "password": 0}) if txn else None

        return Response(
            content=_json.dumps({
                "ok": True,
                "status": status.status,
                "paymentStatus": status.payment_status,
                "transaction": {k: str(v) if not isinstance(v, (str, int, float, bool, type(None))) else v for k, v in (txn or {}).items()},
                "balance": pro.get("credits", 0) if pro else 0,
            }, default=str),
            status_code=200,
            media_type="application/json",
        )
    except Exception as e:
        logger.error(f"checkout status error: {e}")
        return Response(content=_json.dumps({"error": str(e)}), status_code=500, media_type="application/json")


# ── Stripe: webhook ───────────────────────────────────────────────────────────
@app.post("/api/webhook/stripe")
async def stripe_webhook(request: Request):
    """
    Stripe webhook handler with HMAC signature verification.

    Idempotency strategy (defence-in-depth):
      1. payment_transactions.update_one with {"paymentStatus": {"$ne": "paid"}}
         is atomic — only one caller (this webhook OR the status poll) wins.
      2. credits_transactions has a unique partial index on stripeSessionId
         (created at startup) so duplicate inserts raise DuplicateKeyError
         instead of silently double-crediting.

    Signature verification:
      - When STRIPE_WEBHOOK_SECRET is set, emergentintegrations.handle_webhook
        calls stripe.Webhook.construct_event(payload, signature, secret) which
        verifies the HMAC and raises on mismatch — we return 400 in that case.
      - Missing verification configuration fails closed.
    """
    try:
        stripe_key = os.environ.get("STRIPE_API_KEY", "")
        webhook_secret = os.environ.get("STRIPE_WEBHOOK_SECRET", "") or None
        if not webhook_secret or not stripe_key:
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
            logger.error(f"webhook signature/parse error: {ve}")
            return Response(content='{"error":"signature verification failed"}',
                            status_code=400, media_type="application/json")

        if event and event.payment_status == "paid":
            session_id = event.session_id
            meta = event.metadata or {}
            pro_id  = meta.get("proId", "")
            credits = int(meta.get("credits", 0))

            D = get_mongo()
            result = await D["payment_transactions"].update_one(
                {"sessionId": session_id, "paymentStatus": {"$ne": "paid"}},
                {"$set": {"status": "complete", "paymentStatus": "paid", "updatedAt": datetime.now(UTC)}},
            )
            if result.modified_count == 1 and pro_id and credits > 0:
                try:
                    await D["credits_transactions"].insert_one({
                        "id": str(uuid.uuid4()), "proId": pro_id,
                        "amount": credits, "type": "purchase",
                        "stripeSessionId": session_id, "status": "paid",
                        "source": "webhook",
                        "createdAt": datetime.now(UTC),
                    })
                    await D["pro_profiles"].update_one({"id": pro_id}, {"$inc": {"credits": credits}})
                    logger.info(f"webhook credited {credits} to pro={pro_id} session={session_id}")
                except Exception as dup:
                    # Unique index on stripeSessionId — duplicate suppressed
                    logger.info(f"webhook duplicate credit suppressed for session={session_id}: {dup}")
            else:
                logger.info(f"webhook idempotent skip: session={session_id} already credited (or no metadata)")

        return Response(content='{"ok":true}', status_code=200, media_type="application/json")
    except Exception as e:
        logger.warning(f"webhook error: {e}")
        return Response(content=_json.dumps({"error": str(e)}), status_code=400, media_type="application/json")


def _is_sse_request(request: Request, path: str) -> bool:
    """Detect Server-Sent Events requests that need streaming proxy."""
    accept = request.headers.get("accept", "")
    return path.endswith("/stream") or "text/event-stream" in accept


# ── Startup: indexes + weekly Pro Spotlight scheduler ────────────────────────
async def _refresh_spotlight_via_nextjs():
    """Calls the Next.js POST /api/pro/spotlight to regenerate weekly winners."""
    try:
        async with httpx.AsyncClient(timeout=60) as client:
            r = await client.post(f"{NEXTJS_URL}/api/pro/spotlight")
            logger.info(f"weekly spotlight refresh status={r.status_code} body={r.text[:200]}")
    except Exception as e:
        logger.error(f"weekly spotlight refresh failed: {e}")


@app.on_event("startup")
async def _startup_indexes_and_cron():
    global scheduler
    try:
        D = get_mongo()
        # Idempotent unique index — prevents double-grant on Stripe session re-delivery
        await D["credits_transactions"].create_index(
            "stripeSessionId",
            unique=True,
            partialFilterExpression={"stripeSessionId": {"$type": "string"}},
            name="uniq_stripeSessionId",
        )
        logger.info("ensured unique index credits_transactions.stripeSessionId")
    except Exception as e:
        logger.warning(f"index ensure failed (continuing): {e}")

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

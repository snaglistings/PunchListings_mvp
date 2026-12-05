"""
Compatibility shim for emergentintegrations.payments.stripe.checkout.
Wraps the stripe SDK to provide the same StripeCheckout interface.
"""
from __future__ import annotations
from dataclasses import dataclass, field
from typing import Optional, List
import logging

logger = logging.getLogger(__name__)

try:
    import stripe as _stripe
except ImportError:
    _stripe = None  # type: ignore


@dataclass
class CheckoutSessionRequest:
    amount: float
    currency: str
    success_url: str
    cancel_url: str
    payment_methods: List[str] = field(default_factory=lambda: ["card"])
    metadata: dict = field(default_factory=dict)
    idempotency_key: Optional[str] = None


@dataclass
class CheckoutSessionResponse:
    session_id: str
    url: str


@dataclass
class CheckoutStatusResponse:
    status: str
    payment_status: str
    session_id: str
    amount_total: int
    currency: str
    metadata: dict
    livemode: bool
    mode: str


@dataclass
class WebhookEvent:
    session_id: str
    payment_status: str
    metadata: dict


class StripeCheckout:
    def __init__(self, api_key: str, webhook_url: str = "", webhook_secret: str = ""):
        self._api_key = api_key
        self._webhook_url = webhook_url
        self._webhook_secret = webhook_secret

    def _client(self):
        if _stripe is None:
            raise RuntimeError("stripe package is not installed. Run: pip install stripe")
        _stripe.api_key = self._api_key
        return _stripe

    async def create_checkout_session(
        self, req: CheckoutSessionRequest
    ) -> CheckoutSessionResponse:
        s = self._client()
        amount_cents = round(req.amount * 100)

        params: dict = {
            "mode": "payment",
            "line_items": [
                {
                    "price_data": {
                        "currency": req.currency,
                        "unit_amount": amount_cents,
                        "product_data": {"name": "Credits"},
                    },
                    "quantity": 1,
                }
            ],
            "success_url": req.success_url,
            "cancel_url": req.cancel_url,
            "metadata": req.metadata,
        }

        methods = [m for m in req.payment_methods if m in ("card", "cashapp", "link")]
        if methods:
            params["payment_method_types"] = methods

        if req.idempotency_key:
            params['idempotency_key']=req.idempotency_key
        session = s.checkout.Session.create(**params)
        return CheckoutSessionResponse(session_id=session.id, url=session.url)

    async def get_checkout_status(self, session_id: str) -> CheckoutStatusResponse:
        s = self._client()
        session = s.checkout.Session.retrieve(session_id)
        return CheckoutStatusResponse(
            status=session.status,
            payment_status=session.payment_status,
            session_id=session.id, amount_total=session.amount_total, currency=session.currency,
            metadata=dict(session.metadata or {}), livemode=session.livemode, mode=session.mode,
        )

    async def handle_webhook(self, body: bytes, sig: str) -> Optional[WebhookEvent]:
        s = self._client()
        if not self._webhook_secret or not sig:
            raise ValueError("Webhook signature verification required")
        event = s.Webhook.construct_event(body, sig, self._webhook_secret)

        event_type = event.get("type") if isinstance(event, dict) else event["type"]
        if event_type in ("checkout.session.completed", "checkout.session.async_payment_succeeded"):
            obj = (
                event.get("data", {}).get("object", {})
                if isinstance(event, dict)
                else event["data"]["object"]
            )
            return WebhookEvent(
                session_id=obj.get("id", ""),
                payment_status=obj.get("payment_status", ""),
                metadata=obj.get("metadata", {}),
            )
        return None

"""
Compatibility shim for emergentintegrations.payments.stripe.checkout.
Wraps the stripe SDK to provide the same StripeCheckout interface.
"""
from __future__ import annotations
from dataclasses import dataclass, field
from typing import Optional, List
import logging
import json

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
    event_type: str = ''
    event_id: str = ''
    livemode: bool = False
    object_id: str = ''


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
            "payment_intent_data": {"metadata": req.metadata},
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
        # Verify the original bytes before parsing. SDK versions differ in whether
        # their Event and StripeObject support dict.get(); do not depend on that.
        s.Webhook.construct_event(body, sig, self._webhook_secret)
        event = json.loads(body)
        if not isinstance(event,dict) or type(event.get("livemode")) is not bool:
            raise ValueError("Invalid event envelope")
        event_type=event.get("type")
        checkout_types=("checkout.session.completed","checkout.session.async_payment_succeeded","checkout.session.async_payment_failed","checkout.session.expired")
        reversal_types=("charge.refunded","refund.created","refund.updated","refund.failed","charge.dispute.created","charge.dispute.updated","charge.dispute.closed","charge.dispute.funds_reinstated","charge.dispute.funds_withdrawn")
        if event_type not in checkout_types+reversal_types:
            return None
        obj=event["data"]["object"]
        if not isinstance(obj,dict) or not isinstance(obj.get("id"),str) or not obj["id"] or not isinstance(event.get("id"),str) or not event["id"]:
            raise ValueError("Invalid event identity")
        if event_type in checkout_types:
            return WebhookEvent(session_id=obj["id"],payment_status=obj.get("payment_status",""),
                metadata=obj.get("metadata") or {},event_type=event_type,event_id=event["id"],livemode=event["livemode"])
        return WebhookEvent(session_id="",payment_status="",metadata={},event_type=event_type,
            event_id=event["id"],livemode=event["livemode"],object_id=obj["id"])

    async def get_reversal_evidence(self,event):
        """Retrieve current provider object and its originating charge, never trust event amounts."""
        s=self._client()
        if event.event_type.startswith("charge.dispute."):
            obj=s.Dispute.retrieve(event.object_id)
            charge=s.Charge.retrieve(obj.charge)
            kind="dispute"
        elif event.event_type.startswith("refund."):
            obj=s.Refund.retrieve(event.object_id)
            charge=s.Charge.retrieve(obj.charge)
            kind="refund"
        else:
            charge=s.Charge.retrieve(event.object_id)
            obj=charge
            kind="charge"
        intent=s.PaymentIntent.retrieve(charge.payment_intent)
        sessions=s.checkout.Session.list(payment_intent=intent.id,limit=2)
        if len(sessions.data)!=1:
            raise ValueError("Reversal checkout ambiguous")
        session=sessions.data[0]
        if obj.id!=event.object_id or session.payment_intent!=intent.id or charge.payment_intent!=intent.id or session.amount_total!=charge.amount or session.currency!=charge.currency or session.livemode!=charge.livemode or (kind!="charge" and obj.currency!=charge.currency):
            raise ValueError("Reversal binding mismatch")
        return {"kind":kind,"objectId":obj.id,"chargeId":charge.id,"intentId":intent.id,
            "sessionId":session.id,"liveMode":charge.livemode,"currency":charge.currency,
            "originalAmount":charge.amount,"amount":charge.amount_refunded if kind=="charge" else obj.amount,
            "status":("refunded" if charge.refunded else "partial") if kind=="charge" else obj.status,
            "metadata":dict(session.metadata or {})}

"""Isolated payment scheduler and recovery qualification (mock provider, disposable MongoDB).

Exercises provider-independent scheduler authorization, payment reconciliation,
pending/interrupted transaction recovery, duplicate and concurrent scheduler
invocations, refund/reversal recovery, exact-once credit issuance, safe
scheduler shutdown, and financial record preservation without contacting
Stripe or bypassing environment isolation guards.
"""
import asyncio
import os
import sys
from datetime import datetime, UTC
from hashlib import sha256
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

import pytest
from motor.motor_asyncio import AsyncIOMotorClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from payment_ledger import (
    fulfill_payment,
    reconcile_payments,
    reconcile_reserved_checkouts,
)
from reversal_ledger import reconcile_reversals
from staging_runtime_safety import (
    configure_runtime_scheduler,
    payment_recovery_authorized,
    run_payment_recovery,
    staging_scheduler_authorized,
)


def _isolated_mongo():
    name = os.environ["DB_NAME"]
    assert name.startswith("policy_staging_")
    assert os.environ["CONFIRM_ISOLATED_STAGING"] == "true"
    assert os.environ["MONGO_URL"] == f"mongodb://127.0.0.1:42491/{name}"
    client = AsyncIOMotorClient(os.environ["MONGO_URL"])
    return client, client[name + "_scheduler_recovery_test"]


def _authorized_staging_env(with_mock_stripe=False):
    env = {
        "APP_ENV": "staging",
        "STAGING_SCHEDULER_ENABLED": "true",
        "STAGING_SCHEDULER_QUALIFIED": "true",
        "STAGING_PAYMENT_RECOVERY_ENABLED": "true",
        "STAGING_PAYMENT_RECOVERY_QUALIFIED": "true",
    }
    if with_mock_stripe:
        env["STRIPE_API_KEY"] = "sk_test_mock_isolated_only"
        env["STRIPE_WEBHOOK_SECRET"] = "whsec_mock_isolated_only_1234"
    return env


def test_scheduler_authorization_and_safe_shutdown(monkeypatch):
    import server

    shutdown_calls = []

    class FakeScheduler:
        def __init__(self, **kwargs):
            self.kwargs = kwargs
            self.jobs = []
            self.started = False

        def add_job(self, fn, trigger, **kwargs):
            self.jobs.append((fn, trigger, kwargs))

        def start(self):
            self.started = True

        def shutdown(self, wait=False):
            shutdown_calls.append(wait)

    # Isolated mode keeps scheduler and payment recovery disabled by default.
    isolated_env = {"APP_ENV": "isolated", "CONFIRM_ISOLATED_STAGING": "true"}
    assert not staging_scheduler_authorized(isolated_env)
    assert not payment_recovery_authorized(isolated_env)
    assert (
        configure_runtime_scheduler(
            FakeScheduler, object(), lambda: None, lambda: None, isolated_env
        )
        is None
    )

    # Authorized configuration registers weekly_spotlight and payment-recovery.
    scheduler = configure_runtime_scheduler(
        FakeScheduler,
        object(),
        lambda: None,
        lambda: None,
        _authorized_staging_env(),
    )
    assert scheduler is not None
    assert scheduler.started is True
    job_ids = [j[2]["id"] for j in scheduler.jobs]
    assert job_ids == ["weekly_spotlight", "payment-recovery"]
    assert scheduler.jobs[1][2]["max_instances"] == 1
    assert scheduler.jobs[1][2]["coalesce"] is True

    # Safe shutdown calls shutdown(wait=False) cleanly and tolerates None.
    monkeypatch.setattr(server, "scheduler", scheduler)
    asyncio.run(server._shutdown_scheduler())
    assert shutdown_calls == [False]

    monkeypatch.setattr(server, "scheduler", None)
    asyncio.run(server._shutdown_scheduler())
    assert shutdown_calls == [False]


def test_payment_scheduler_recovery_lifecycle():
    async def exercise():
        client, D = _isolated_mongo()
        try:
            async def get_db():
                return D

            # 1. Pending verified transaction + legacy/completed records that must be preserved.
            ident = uuid4().hex
            sid = "cs_test_" + ident
            pro_id = "p" + ident
            user_id = "u" + ident
            await D["pro_profiles"].insert_one(
                {"id": pro_id, "userId": user_id, "credits": 20}
            )
            await D["payment_transactions"].insert_one(
                {
                    "_id": ident,
                    "id": ident,
                    "sessionId": sid,
                    "proId": pro_id,
                    "userId": user_id,
                    "packageId": "starter",
                    "credits": 10,
                    "amount": 12.0,
                    "amountCents": 1200,
                    "currency": "usd",
                    "liveMode": False,
                    "fulfillmentVersion": 1,
                    "reversalPolicyVersion": 1,
                    "paymentStatus": "paid",
                    "fulfillmentState": "pending",
                    "verifiedAt": datetime.now(UTC),
                }
            )

            # Historical legacy payment (no fulfillmentVersion=1) must remain untouched.
            legacy_id = "legacy-" + uuid4().hex
            legacy_doc = {
                "_id": legacy_id,
                "id": legacy_id,
                "sessionId": "cs_legacy_" + legacy_id,
                "proId": pro_id,
                "userId": user_id,
                "credits": 5,
                "amount": 6.0,
                "paymentStatus": "paid",
                "fulfillmentState": "pending",
            }
            await D["payment_transactions"].insert_one(legacy_doc)

            # 2. Reserved checkout reconciled via mock Stripe checkout factory (no live network).
            res_id = uuid4().hex
            res_sid = "cs_test_res_" + res_id
            res_pro = "pr" + res_id
            res_user = "ur" + res_id
            await D["pro_profiles"].insert_one(
                {"id": res_pro, "userId": res_user, "credits": 5}
            )
            await D["payment_transactions"].insert_one(
                {
                    "_id": res_id,
                    "id": res_id,
                    "sessionId": res_sid,
                    "proId": res_pro,
                    "userId": res_user,
                    "packageId": "starter",
                    "credits": 10,
                    "amount": 12.0,
                    "amountCents": 1200,
                    "currency": "usd",
                    "liveMode": False,
                    "fulfillmentVersion": 1,
                    "paymentStatus": "unpaid",
                    "fulfillmentState": "unverified",
                    "couponSnapshot": {
                        "reservationKey": "rk_" + res_id,
                        "bonus": 0,
                        "code": "MOCK",
                    },
                    "createdAt": datetime.now(UTC),
                }
            )

            mock_provider_calls = []

            class MockStripeCheckout:
                def __init__(self, api_key):
                    assert api_key.startswith("sk_test_")

                async def get_checkout_status(self, session_id):
                    mock_provider_calls.append(session_id)
                    assert session_id == res_sid
                    return SimpleNamespace(
                        session_id=res_sid,
                        status="complete",
                        payment_status="paid",
                        amount_total=1200,
                        currency="usd",
                        livemode=False,
                        mode="payment",
                        metadata={
                            "internalId": res_id,
                            "proId": res_pro,
                            "userId": res_user,
                            "packageId": "starter",
                            "credits": "10",
                            "couponReservation": "rk_" + res_id,
                            "couponBonus": "0",
                        },
                    )

            env = _authorized_staging_env(with_mock_stripe=True)

            # 3. Concurrent + duplicate scheduler invocations -> exact-once credit issuance.
            results = await asyncio.gather(
                *(
                    run_payment_recovery(
                        env,
                        get_db,
                        reconcile_payments,
                        reconcile_reversals,
                        reconcile_reserved_checkouts,
                        MockStripeCheckout,
                    )
                    for _ in range(6)
                )
            )
            assert all(r is True for r in results)

            # Duplicate follow-up invocation must be a no-op for already-settled records.
            assert (
                await run_payment_recovery(
                    env,
                    get_db,
                    reconcile_payments,
                    reconcile_reversals,
                    reconcile_reserved_checkouts,
                    MockStripeCheckout,
                )
                is True
            )

            assert (await D["pro_profiles"].find_one({"id": pro_id}))["credits"] == 30
            assert (
                await D["credits_transactions"].count_documents(
                    {"proId": pro_id, "type": "purchase"}
                )
                == 1
            )
            assert (
                await D["payment_transactions"].find_one({"_id": ident})
            )["fulfillmentState"] == "completed"
            assert (await D["pro_profiles"].find_one({"id": res_pro}))["credits"] == 15
            assert (
                await D["credits_transactions"].count_documents(
                    {"proId": res_pro, "type": "purchase"}
                )
                == 1
            )
            assert res_sid in mock_provider_calls

            # Legacy financial record must be preserved verbatim.
            assert await D["payment_transactions"].find_one({"_id": legacy_id}) == legacy_doc

            # 4. Refund & reversal recovery via scheduler:
            # First insert a reversal for an uncompleted payment -> deferred as payment_not_ready.
            early_id = uuid4().hex
            early_sid = "cs_test_early_" + early_id
            early_pro = "pe" + early_id
            early_user = "ue" + early_id
            await D["pro_profiles"].insert_one(
                {"id": early_pro, "userId": early_user, "credits": 10}
            )
            await D["payment_transactions"].insert_one(
                {
                    "_id": early_id,
                    "id": early_id,
                    "sessionId": early_sid,
                    "proId": early_pro,
                    "userId": early_user,
                    "packageId": "starter",
                    "credits": 10,
                    "amount": 12.0,
                    "amountCents": 1200,
                    "currency": "usd",
                    "liveMode": False,
                    "fulfillmentVersion": 1,
                    "reversalPolicyVersion": 1,
                    "paymentStatus": "unpaid",
                    "fulfillmentState": "unverified",
                }
            )
            early_rev_id = "rev_" + early_id
            await D["payment_reversal_events"].insert_one(
                {
                    "_id": early_rev_id,
                    "eventId": "evt_" + early_id,
                    "liveMode": False,
                    "sessionId": early_sid,
                    "kind": "refund",
                    "objectId": "re_" + early_id,
                    "providerStatus": "succeeded",
                    "amountCents": 600,
                    "currency": "usd",
                    "settlementPolicyVersion": 1,
                    "createdAt": datetime.now(UTC),
                }
            )

            # Refund reversal for the already-completed payment `ident`.
            key = sha256(sid.encode()).hexdigest()
            profile = await D["pro_profiles"].find_one({"id": pro_id})
            await D["payment_transactions"].update_one(
                {"_id": ident}, {"$set": {"grantProfileDocumentId": profile["_id"]}}
            )
            rev_id = "rev_" + ident
            await D["payment_reversal_events"].insert_one(
                {
                    "_id": rev_id,
                    "eventId": "evt_ref_" + ident,
                    "liveMode": False,
                    "sessionId": sid,
                    "kind": "refund",
                    "objectId": "re_" + ident,
                    "providerStatus": "succeeded",
                    "amountCents": 600,
                    "currency": "usd",
                    "settlementPolicyVersion": 1,
                    "createdAt": datetime.now(UTC),
                }
            )

            no_provider_env = _authorized_staging_env(with_mock_stripe=False)
            await asyncio.gather(
                *(
                    run_payment_recovery(
                        no_provider_env,
                        get_db,
                        reconcile_payments,
                        reconcile_reversals,
                        reconcile_reserved_checkouts,
                        lambda **kw: (_ for _ in ()).throw(AssertionError("no provider")),
                    )
                    for _ in range(4)
                )
            )

            # Completed payment's 50% refund deducted 5 credits once (30 -> 25).
            settled_profile = await D["pro_profiles"].find_one({"id": pro_id})
            assert settled_profile["credits"] == 25
            assert settled_profile["reversalSettlements"][key]["deducted"] == 5
            settled_rev = await D["payment_reversal_events"].find_one({"_id": rev_id})
            assert settled_rev.get("settlementCheckedAt") is not None

            # Early reversal retained with payment_not_ready review state (not deleted).
            early_rev = await D["payment_reversal_events"].find_one({"_id": early_rev_id})
            assert early_rev is not None
            assert early_rev.get("settlementCheckedAt") is None
            assert early_rev.get("settlementError") == "payment_not_ready"

            # 5. Interrupted transaction recovery via scheduler:
            int_id = uuid4().hex
            int_sid = "cs_test_int_" + int_id
            int_pro = "pi" + int_id
            int_user = "ui" + int_id
            await D["pro_profiles"].insert_one(
                {"id": int_pro, "userId": int_user, "credits": 10}
            )
            int_txn = {
                "_id": int_id,
                "id": int_id,
                "sessionId": int_sid,
                "proId": int_pro,
                "userId": int_user,
                "packageId": "starter",
                "credits": 10,
                "amount": 12.0,
                "amountCents": 1200,
                "currency": "usd",
                "liveMode": False,
                "fulfillmentVersion": 1,
                "paymentStatus": "unpaid",
                "fulfillmentState": "unverified",
            }
            await D["payment_transactions"].insert_one(int_txn)
            int_ev = SimpleNamespace(
                session_id=int_sid,
                status="complete",
                payment_status="paid",
                amount_total=1200,
                currency="usd",
                livemode=False,
                mode="payment",
                metadata={
                    "internalId": int_id,
                    "proId": int_pro,
                    "userId": int_user,
                    "packageId": "starter",
                    "credits": "10",
                },
            )
            counter = [0]

            class InterruptingCollection:
                def __init__(self, col):
                    self.col = col

                def __getattr__(self, attr):
                    return getattr(self.col, attr)

                async def update_one(self, *args, **kwargs):
                    res = await self.col.update_one(*args, **kwargs)
                    counter[0] += 1
                    if counter[0] == 2:
                        raise RuntimeError("simulated interruption after credit grant")
                    return res

            class InterruptingDB:
                def __getitem__(self, k):
                    return InterruptingCollection(D[k])

            with pytest.raises(RuntimeError, match="simulated interruption"):
                await fulfill_payment(InterruptingDB(), int_txn, int_ev)

            # Recovery via scheduler completes the interrupted transaction with exact-once credits.
            await run_payment_recovery(
                no_provider_env,
                get_db,
                reconcile_payments,
                reconcile_reversals,
                reconcile_reserved_checkouts,
                lambda **kw: (_ for _ in ()).throw(AssertionError("no provider")),
            )
            assert (await D["pro_profiles"].find_one({"id": int_pro}))["credits"] == 20
            assert (
                await D["credits_transactions"].count_documents(
                    {"proId": int_pro, "type": "purchase"}
                )
                == 1
            )
            assert (
                await D["payment_transactions"].find_one({"_id": int_id})
            )["fulfillmentState"] == "completed"
        finally:
            await client.drop_database(D.name)
            client.close()

    asyncio.run(exercise())

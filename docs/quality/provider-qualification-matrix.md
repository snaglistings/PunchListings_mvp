# Controlled External Provider Qualification Matrix (PROD-05, PROD-06, PROD-07)

Status: **HOLD (Owner Authorization Required)**.
This document specifies the exact configuration, preflight checks, and acceptance evidence required before enabling Stripe test-mode, Resend designated-inbox delivery, or a separate Object Storage bucket. No external provider call is authorized by this document.

## PROD-05 — Stripe Test-Mode Qualification

- **Preflight validator:** `validateStripeTestQualification` (`frontend/lib/provider-qualification.mjs`)
- **Offline regression coverage:** `backend/tests/test_stripe_endpoint_lifecycle.py`, `backend/tests/test_payment_ledger.py`, `backend/tests/test_reversal_policy.py`, `backend/tests/test_coupon_reservations.py`, `frontend/tests/payment-discrepancies.test.mjs`, `frontend/tests/provider-qualification.test.mjs`
- **Required controlled configuration:**
  - `CONFIRM_STRIPE_TEST_QUALIFICATION=true`
  - `STRIPE_API_KEY=sk_test_*` (live `sk_live_*` keys strictly refused)
  - `STRIPE_WEBHOOK_SECRET=whsec_*` (minimum 16 chars)
  - `STRIPE_ENABLE_CASHAPP=0`
  - `APP_ENV=production` or explicitly approved isolated test environment (never operational staging)
- **Required terminal acceptance evidence:**
  1. Signed test-mode checkout creation verifying amount, currency, test mode, and owning pro account.
  2. Signed webhook delivery (`checkout.session.completed`) issuing exact whole-number credits once.
  3. Duplicate webhook replay producing zero additional credits (idempotent ledger).
  4. Asynchronous payment completion (`checkout.session.async_payment_succeeded` / `failed`).
  5. Test refund and reversal recovery recording bounded audit state without negative drift.
  6. Redacted Stripe test event IDs and reconciliation output recorded without secrets.

## PROD-06 — Resend Designated-Inbox Qualification

- **Preflight validator:** `validateResendInboxQualification` (`frontend/lib/provider-qualification.mjs`)
- **Offline regression coverage:** `backend/tests/test_email_worker_scheduler.py`, `backend/tests/test_payment_receipt_outbox.py`, `frontend/tests/password-recovery.test.mjs`, `frontend/tests/account-verification.test.mjs`, `frontend/tests/provider-qualification.test.mjs`
- **Required controlled configuration:**
  - `CONFIRM_RESEND_INBOX_QUALIFICATION=true`
  - `EMAIL_PROVIDER_ENABLED=true`
  - `RESEND_API_KEY=re_*` (restricted sending key)
  - `RESEND_FROM_EMAIL="PunchListings <notifications@mail.punchlistings.com>"` (verify this exact sender and domain in the provider console)
  - `QUALIFICATION_DESIGNATED_RECIPIENT=<owner-approved test inbox>`
  - `EMAIL_WORKER_SCHEDULER_ENABLED=true`, `EMAIL_WORKER_SCHEDULER_QUALIFIED=true`, `EMAIL_SCHEDULER_SECRET` (`>= 32` chars)
- **Required terminal acceptance matrix (designated test inbox only):**
  1. Verification link delivery + destination-bound token validation.
  2. Password recovery email + single-use atomic reset claim.
  3. Guest lead verification email + code confirmation.
  4. Payment receipt outbox dispatch via `/api/internal/payment-receipt-worker`.
  5. All 8 authenticated `/api/internal/*` email workers returning 200 with redacted provider accepted IDs.
  6. Duplicate-send suppression and uncertain-delivery outbox retention verified with zero secret leakage.

## PROD-07 — Separate Object Storage Bucket Qualification

- **Preflight validator:** `validateObjectStorageQualification` (`frontend/lib/provider-qualification.mjs`)
- **Offline regression coverage:** `frontend/tests/staging-media-storage.test.mjs`, `frontend/tests/landing-media.integration.mjs`, `frontend/tests/provider-qualification.test.mjs`, `frontend/tests/database-config.test.mjs`, `frontend/tests/provider-safety.test.mjs`
- **Latest local-only acceptance:** product/test revision `0e701bd9d3b0b7adfb2f165e5ba14d2f4c27c0c3` passed authenticated media CRUD, real image/MP4 uploads, validation, playback/ranges, replacement, access controls, and cleanup against the disposable local app with `LANDING_MEDIA_STORAGE_MODE=isolated-local`.
- This acceptance used no Object Storage bucket or provider call; the separate-bucket qualification below remains owner-held.
- **Required controlled configuration:**
  - `CONFIRM_OBJECT_STORAGE_QUALIFICATION=true`
  - `PRODUCTION_LANDING_MEDIA_BUCKET_ID=<separate production bucket ID>` (must differ from `LANDING_MEDIA_BUCKET_ID`)
  - `LANDING_MEDIA_STORAGE_MODE` unset (must not be `isolated-local`)
- **Required terminal acceptance procedure:**
  1. Upload valid image/video object with MIME and magic-byte validation under isolated namespace.
  2. Reject path traversal (`..`), invalid MIME/magic bytes, and unauthorized non-admin mutations.
  3. Verify streaming download and byte-range response headers.
  4. Verify object replacement and deletion leave zero orphaned objects.
  5. Verify generic error responses on storage failure without exposing bucket IDs or credentials.

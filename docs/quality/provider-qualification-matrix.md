# Controlled External Provider Qualification Matrix (Eight Integrations)

Status: **HOLD (Owner Authorization Required)**.
This document records the current candidate’s source coverage and owner holds for all eight provider integrations. No external provider call is authorized by this document. Exact configuration names and shared production runtime checks are listed in `docs/quality/production-configuration-matrix.md`.

## Current-candidate status — tested source `e66ed7c`

Package 03 local qualification passed the production build, frontend suite, isolated backend and HTTP suites, local media/wallet checks, and cumulative browser/runtime acceptance. No external provider was called. Production activation remains unauthorized.

| Integration | Current source and offline evidence | External qualification | Production activation |
|---|---|---|---|
| Stripe | Checkout, webhook, ledger, financial recovery, and fail-closed preflight tests passed in current-source isolated acceptance. No Stripe request occurred. | Not run. | Not authorized. |
| Resend email | Mock transport, outbox, scheduler and designated-inbox preflight coverage passed; external delivery was not attempted. Six npm moderate advisory records remain in its major-only transitive formatter chain. | Not run. | Not authorized. |
| Replit Object Storage | Current-source local image/video upload, validation, playback/ranges, replacement, access control and cleanup passed against isolated local storage. No bucket was used. | Not run. | Not authorized. |
| Groq classification | Staging remains guarded off; mock/disabled classification and current isolated admin usage checks passed without a provider call. Both dedicated secret-name spellings remain accepted. | Not run. | Not authorized. |
| Twilio SMS | Mock transport and provider-denial checks passed; no SMS was sent. | Not run. | Not authorized. |
| Google OAuth/OIDC | Routes and configuration are absent from this candidate. A separate release branch contains an implementation, but its tests and evidence belong only to that branch. | Not run. | Not authorized. |
| Google Places | Current code has a direct Google review-import route only; quota reservation, provider adapter, and candidate-specific quota/failure qualification are absent. | Not run. | Not authorized. |
| Google Business Profile | Routes and configuration are absent from this candidate. A separate branch’s implementation is not integrated or qualified here. | Not run. | Not authorized. |

The separate `origin/release/google-integrated-beta-candidate` ref remains unmerged. From common base `344f26f1ad6cb3c6261b0dacd93a0c4a5a35981d`, this candidate is 148 commits ahead and the Google branch is 161 commits ahead. A structural inventory found 24 paths changed on both sides with different contents, including auth/session, database configuration/schema, provider safety, and review-import surfaces. This is not a semantic review; no implementation or test evidence transfers between branches. Do not merge the branch wholesale or copy credentials/flags. The next engineering step is a focused semantic reconciliation and candidate-specific disposable tests for OAuth, Places quota/failure handling, and Business Profile.

No provider calls, live Object Storage uploads, inbox deliveries, SMS sends, Google requests, production database access, or spend-record queries occurred in this qualification. The media checks used isolated local storage only.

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

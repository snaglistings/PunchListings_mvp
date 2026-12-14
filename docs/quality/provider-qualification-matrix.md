# Controlled External Provider Qualification Matrix (Eight Integrations)

Status: **HOLD (Owner Authorization Required)**.
This document records the current candidate’s source coverage and owner holds for all eight provider integrations. No external provider call is authorized by this document. Exact configuration names and shared production runtime checks are listed in `docs/quality/production-configuration-matrix.md`.

## Current-candidate status — product source `6ed81ff418e8ef384cfc7f6de9ee2544610a2aa0`; Google package `4ccb1f1`

The current candidate retains the Google OAuth/OIDC, Places, and Business Profile implementation plus the merged administrator user-management and phone-correction changes. On the current source, the frontend suite passed 496/496, both Node 20 and Node 22 sanitized production builds generated 126/126 pages, cumulative isolated backend/browser acceptance passed 96 tests with 2 gated skips and 46 subtests, HTTP acceptance passed 57/57, and the dedicated administrator phone-correction browser passed. The Google flow-specific provider-independent evidence remains documented; no Google provider request occurred. All eight integrations remain externally unqualified and production activation remains unauthorized.

| Integration | Current source and offline evidence | External qualification | Production activation |
|---|---|---|---|
| Stripe | Checkout, webhook, ledger, financial recovery, and fail-closed preflight tests passed in current-source isolated acceptance. No Stripe request occurred. | Not run. | Not authorized. |
| Resend email | Mock transport, outbox, scheduler and designated-inbox preflight coverage passed; external delivery was not attempted. Six npm moderate advisory records remain in its major-only transitive formatter chain. | Not run. | Not authorized. |
| Replit Object Storage | Current-source local image/video upload, validation, playback/ranges, replacement, access control and cleanup passed against isolated local storage. No bucket was used. | Not run. | Not authorized. |
| Groq classification | Staging remains guarded off; mock/disabled classification and current isolated admin usage checks passed without a provider call. Both dedicated secret-name spellings remain accepted. | Not run. | Not authorized. |
| Twilio SMS | Mock transport and provider-denial checks passed; no SMS was sent. | Not run. | Not authorized. |
| Google OAuth/OIDC | Purpose-separated login, signup and account linking; state/nonce validation; verified-email identity binding; mock-provider isolation; legal consent remains required for signup. Isolated unit, disposable MongoDB and browser flows passed. | No Google request; external OAuth/client qualification not run. | Not authorized. |
| Google Places | Guarded address/business search, atomic bounded usage reservations, refund of unused reservations, quota exhaustion behavior, and synthetic review preview. The import route cannot persist provider reviews into the native review ledger. Unit, disposable MongoDB and browser flows passed. | No Google request; API-key restrictions and billed API qualification not run. | Not authorized. |
| Google Business Profile | Separate OAuth purpose and `business.manage` consent, encrypted refresh-token association bound to account/profile, location selection, preview/revoke lifecycle, and same-origin protected reads. Isolated unit, disposable MongoDB and browser flows passed. | No Google request; provider access, scopes and live token-storage qualification not run. | Not authorized. |

## Current security-scan findings — 2026-12-14

- Dependency audit counts were 1 critical, 46 high, 52 moderate, and 19 low. The reported Python critical/high packages (`aiohttp 3.9.5`, `httpx2 2.9.1`, `httpcore2 2.9.1`) do not match the current `uv.lock` or installed versions (`aiohttp 3.14.5`, `httpx 0.28.1`, `httpcore 1.0.9`). Treat this as an unresolved scanner/lock attribution discrepancy, not a clean result; do not add absent packages to address it.
- The dependency scan also reports moderate `glob 10.5.0` and `minimatch 9.0.9` records through the current Resend formatter chain. No major provider-package upgrade was made.
- SAST reported one medium open-redirect warning. The existing Google completion route validates destinations against a same-origin sentinel and rejects protocol-relative, backslash, and control-character forms; the finding was reviewed but not suppressed.
- HoundDog reported a medium JWT-PII warning and a low local-storage preference warning. The cited phone/name claims are absent from the reviewed token payload; email remains a token claim and still merits privacy-owner review. The low finding concerns preference booleans.

The separate `origin/release/google-integrated-beta-candidate` ref remains unmerged. The historical comparison at the pre-integration candidate found 24 overlapping source paths with different contents; their semantic dispositions are recorded in the current execution register. The current refs each contain 161 commits after common base `344f26f1ad6cb3c6261b0dacd93a0c4a5a35981d`; 59 paths are now changed on both sides. This path count is not evidence that all 59 are equivalent. The current candidate integrates the required Google flows without merging the separate branch wholesale, while retaining its own stricter database, session, policy, provider and local-media safeguards. No branch-specific test result transfers to this candidate.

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

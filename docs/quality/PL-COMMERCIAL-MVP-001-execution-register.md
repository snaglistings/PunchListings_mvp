# PL-COMMERCIAL-MVP-001 — Commercial MVP Completion Register

**Status:** PARTIALLY IMPLEMENTED — release remains **HOLD**.
**Source candidate:** `staging/active-pl-dev-exec-001` at `6ed81ff418e8ef384cfc7f6de9ee2544610a2aa0` (2026-12-14); this source commit contains the qualified code and tests described below.
**Remote before synchronization:** GitHub staging was `bb0c5d60bbf99150bc2103b0674f0118f3faf91a`; the candidate was 45 commits ahead and 0 behind. The previously reported baseline `57a2ff93257198f396656453edb816adc0a430c6` is an ancestor of the candidate; all 40 baseline commits remain in history.
**Evidence scope:** current-source tests/builds and disposable loopback only. No managed, original, or production database was queried.

## Candidate reconciliation and terminal checks

- The earlier baseline commit `57a2ff9` is present in current ancestry; its 40 commits are preserved, followed by four previously existing successor commits and this corrective source commit. The live remote was read-only checked at `bb0c5d6`; no reset, rebase, merge into `main`, or force-push occurred.
- The only mounted product workspace is the staging checkout. No separate original PunchListings workspace is present. The existing `gitsafe-backup/main` ref and other worktrees were left intact.
- The private evidence directory remains present with mode `0700`; no private evidence file was opened, changed, or moved.
- The previously merged administrator phone-correction changes remain in history. This candidate adds conflict rejection, session-failure retry behavior, and a dedicated browser acceptance that verifies record updates, verification reset, redacted audit, and session invalidation.
- Runtime matrix: application shell Node `v20.20.0`; frontend regression/build runner Node `v22.24.0`; Python `3.11.14`; FastAPI `0.140.0`; Uvicorn `0.25.0`; Motor `3.7.1`; PyMongo `4.18.3`; local disposable MongoDB server `7.0.16`; frontend Next.js `16.5.1`, React `19.3.1`, Node MongoDB driver `7.9.0`, and Stripe SDK `15.12.0`.
- `uv lock --check --offline` passed and the Python manifests agree on direct pins. The first isolated preflight could not find FastAPI `0.140.0` artifacts; an allowlisted `uv run` then resolved the existing requirements in a temporary environment and populated the workspace cache. The final offline preflight passed. No application runtime or manifest was changed by that cache fill. The existing `.pythonlibs` runtime still reports bcrypt `4.1.3` while the source lock selects `5.0.0`; `pip check` passes and backend code does not import bcrypt directly, but a managed package refresh must use the qualified lock before release.
- Security scans reported dependency audit counts of 1 critical, 46 high, 52 moderate, and 19 low; one medium SAST warning; and one medium plus one low HoundDog warning. The Python critical/high package attributions do not match `uv.lock` or the installed runtime; the remaining npm moderate records trace through the current Resend formatter chain. The warnings and their evidence-based dispositions are recorded in the current release addendum; no finding was suppressed.
- Sanitized Next.js production builds passed on Node 20 and Node 22, generating 126/126 static pages on each runtime.
- Frontend regression passed **496/496, 0 failed, 0 skipped** on Node 22. The explicitly gated Google auth, Business Profile, and Places disposable-Mongo coverage ran against a loopback-only replica set.
- Cumulative disposable backend/browser acceptance passed: backend non-HTTP **96 passed, 2 gated skips, 46 subtests**; all 15 configured acceptance groups exited successfully. The payment scheduler remained explicitly **DEFERRED**. The separate phone-correction browser acceptance also passed on Node 20.20 with a disposable replica set and synthetic accounts.
- The current-candidate isolated HTTP runner passed its final offline dependency preflight and all **57/57 HTTP tests**. Its broader backend run passed **96 tests, 2 gated skips, and 46 subtests**; authenticated local-media acceptance and the synthetic 393-credit variance review also passed without wallet writes.
- Prior local synthetic rollback evidence is retained for the preceding candidate; no backup/restore implementation changed in this corrective source commit. The hosted pinned-baseline rollback runner was not run because it is CI-only and remains owner-controlled.
- No live provider, real transaction, paid service, managed workflow restart, original-data access, production query, or billing/spend query occurred. No provider or infrastructure cost estimate is supported by the evidence.

## MVP-01 through MVP-24

| ID | Status | Candidate implementation, evidence, and tests | Remaining dependency and next action |
|---|---|---|---|
| MVP-01 | **PARTIALLY IMPLEMENTED** | Baseline ancestry, 40 original commits, four successor commits, current source commit, and live remote ref were reconciled. | No original workspace is mounted; cross-workspace semantic reconciliation remains unverified. |
| MVP-02 | **BLOCKED — OWNER AUTHORIZATION REQUIRED** | Candidate builds and disposable local startup passed. | Managed workflow remains failed; owner must verify staging identity, allowlist, backup acceptance, and authorize a managed readiness check. |
| MVP-03 | **IMPLEMENTED AND VERIFIED** | Runtime manifests, direct Python pins, lock check, offline dependency preflight, and Python 3.11 acceptance passed. The cumulative backend/browser suite passed in both the existing runtime (bcrypt 4.1.3) and temporary pinned-requirements runtime (bcrypt 5.0.0). | Keep managed installation tied to the source lock; do not refresh an active managed service without separate approval. |
| MVP-04 | **PARTIALLY IMPLEMENTED** | Current security scans were run and reconciled against lock/install metadata. | Critical/high attribution mismatch and current npm/SAST/HoundDog warnings need security-owner disposition before promotion; findings were not suppressed. |
| MVP-05 | **IMPLEMENTED AND VERIFIED** | Sanitized production builds on Node 20 and Node 22 generated 126/126 pages on this source. | Managed deployment/build qualification remains separate. |
| MVP-06 | **IMPLEMENTED — ACCEPTANCE OUTSTANDING** | Frontend 496/496; backend 96 passed/2 gated skips/46 subtests; HTTP 57/57; 15 cumulative groups, media/wallet checks, and dedicated admin phone browser passed. | Payment scheduler and hosted pinned-baseline rollback remain deferred/owner-held; local synthetic rollback evidence is from the predecessor candidate. |
| MVP-07 | **BLOCKED — OWNER AUTHORIZATION REQUIRED** | Disposable local identity, migrations, API readiness, and isolated startup passed; no managed database was queried. | Owner must verify staging target, allowlist, backup acceptance, manifest, and authorize any managed readiness check. |
| MVP-08 | **BLOCKED — OWNER AUTHORIZATION REQUIRED** | Synthetic 393-credit variance review remains read-only and passed prior isolated checks. | Original private snapshot and ledger evidence are required; preserve balances until owner-approved reconciliation or approval for a clean launch without legacy balances. |
| MVP-09 | **IMPLEMENTED — ACCEPTANCE OUTSTANDING** | Mock/offline credit and lead-purchase lifecycle plus isolated marketplace tests passed. | Actual Stripe test qualification requires owner-approved test credentials and signed test events. |
| MVP-10 | **IMPLEMENTED AND VERIFIED** | Current-candidate tests cover amounts, whole-number credits, buyer limits, ownership, coupons, matching, refunds, and recovery. | No live money was used; requalify if transaction source changes. |
| MVP-11 | **BLOCKED — OWNER AUTHORIZATION REQUIRED** | Stripe guards and mock/offline tests passed; no Stripe request occurred. | Owner-approved restricted test key, webhook secret, and signed checkout/refund matrix are required. |
| MVP-12 | **IMPLEMENTED — ACCEPTANCE OUTSTANDING** | Offline and disposable tests covered refusal, duplicates, ledger integrity, refunds, reversals, and admin reconciliation. | Actual Stripe delivery, asynchronous events, receipts, and provider transaction IDs remain unqualified. |
| MVP-13 | **IMPLEMENTED AND VERIFIED** | Isolated marketplace acceptance preserved server-authoritative fulfillment and contact-only access; it made no automatic charge or hiring assignment. | No external payment or hiring workflow was asserted. |
| MVP-14 | **BLOCKED — OWNER AUTHORIZATION REQUIRED** | Synthetic wallet review was read-only; refund, adjustment, concurrency, and recovery tests passed. | Historical credit variance remains unresolved and blocks carrying legacy balances into commercial operation. |
| MVP-15 | **IMPLEMENTED — ACCEPTANCE OUTSTANDING** | Mock/offline email verification, recovery, outbox, recipient isolation, retry, and duplicate prevention passed with delivery disabled. | Sender/domain, restricted key, designated recipient, delivery IDs, and worker qualification need owner approval. |
| MVP-16 | **IMPLEMENTED — ACCEPTANCE OUTSTANDING** | Isolated image/video upload, validation, playback/ranges, replacement, access control, deletion, and cleanup passed. | Separate approved storage bucket and recovery qualification remain outstanding; no bucket was contacted. |
| MVP-17 | **PARTIALLY IMPLEMENTED** | Invoice/document lifecycle and manual payment recording are retained; no settlement was asserted. | Verify recipient and settlement destination; keep unsupported online homeowner-to-professional payments disabled until payout qualification. |
| MVP-18 | **BLOCKED — OWNER AUTHORIZATION REQUIRED** | Configuration names and fail-closed requirements are documented; no production values were read. | Owner must verify hosting, production identity, secrets, TLS/origins, provider modes, and spend limits. |
| MVP-19 | **IMPLEMENTED — ACCEPTANCE OUTSTANDING** | Offline session, JWT, cookie, CORS, provider-isolation, authorization, and readiness regressions passed. | Managed HTTPS/readiness, least-privilege database identity, and production values remain unverified. |
| MVP-20 | **IMPLEMENTED — ACCEPTANCE OUTSTANDING** | Mock worker/outbox and recovery suites passed; local synthetic restore evidence remains applicable. | Payment scheduler runtime, hosted recovery, monitoring, alert routing, backup acceptance, and production rollback remain outstanding. |
| MVP-21 | **IMPLEMENTED — ACCEPTANCE OUTSTANDING** | Legal pages, role-specific consent, renewal, accessibility, signup routing, and publication checks passed in isolated acceptance. | Owner/legal reviewer must approve policy wording, credit/refund terms, privacy disclosures, and support contacts. |
| MVP-22 | **IMPLEMENTED AND VERIFIED** | Corrective source candidate is committed as `6ed81ff`; the baseline history remains intact. | Promotion is not authorized; preserve HOLD and complete external gates first. |
| MVP-23 | **IMPLEMENTED — ACCEPTANCE OUTSTANDING** | This register records exact source, runtimes, tests, blockers, and security findings; supporting registers and matrices are linked below. | External provider evidence, original-data reconciliation, managed staging, hosted rollback, backup, and production configuration remain owner-controlled. |
| MVP-24 | **BLOCKED — OWNER AUTHORIZATION REQUIRED** | No deployment, live credential activation, real transaction, production DB operation, or spend query occurred. | Owner authorization is required for each activation step; actual or projected monthly costs cannot be estimated from the available provider/hosting/usage data. |

## Requirement-to-source and evidence index

All paths below are relative to the repository and were verified in the current checkout. Test totals and the common exact-source SHA are recorded above.

- **MVP-01:** `docs/quality/PL-DEV-EXEC-001-execution-register.md`, `docs/quality/PL-PROD-EXEC-001-execution-register.md`, `docs/quality/NCR-2026-12-04.md`.
- **MVP-02:** `start.sh`, `scripts/run-policy-staging.sh`, `scripts/run-local-isolated-http-tests.sh`.
- **MVP-03:** `frontend/package.json`, `frontend/package-lock.json`, `backend/requirements.txt`, `pyproject.toml`, `uv.lock`.
- **MVP-04:** `frontend/package-lock.json`, `docs/quality/provider-qualification-matrix.md`, `docs/quality/production-release-gates.md`.
- **MVP-05:** `frontend/scripts/build.mjs`, `frontend/lib/build-safety.mjs`.
- **MVP-06:** `scripts/run-frontend-tests.sh`, `scripts/run-policy-staging.sh`, `scripts/run-local-isolated-http-tests.sh`, `frontend/tests/rollback-staging.mjs`.
- **MVP-07:** `frontend/lib/database-config.mjs`, `backend/database_config.py`, `scripts/backend-readiness-probe.py`.
- **MVP-08:** `frontend/tests/wallet-variance-isolated.mjs`, `docs/quality/production-release-gates.md`.
- **MVP-09:** `frontend/lib/lead-purchase-ledger.mjs`, `frontend/app/api/leads/[id]/reveal/route.js`, `backend/tests/test_payment_ledger.py`.
- **MVP-10:** `frontend/lib/lead-purchase-ledger.mjs`, `backend/tests/test_payment_ledger.py`, `backend/tests/test_reversal_policy.py`, `frontend/tests/refund-staging.mjs`.
- **MVP-11:** `frontend/lib/provider-qualification.mjs`, `frontend/tests/provider-qualification.test.mjs`, `docs/quality/provider-qualification-matrix.md`.
- **MVP-12:** `backend/tests/test_stripe_endpoint_lifecycle.py`, `backend/tests/test_payment_ledger.py`, `backend/tests/test_reversal_policy.py`, `backend/tests/test_payment_receipt_outbox.py`.
- **MVP-13:** `frontend/app/api/leads/[id]/reveal/route.js`, `frontend/lib/lead-purchase-ledger.mjs`, `frontend/tests/marketplace.browser.mjs`.
- **MVP-14:** `frontend/tests/wallet-variance-isolated.mjs`, `frontend/tests/refund-staging.mjs`, `frontend/tests/admin-adjustment-staging.mjs`.
- **MVP-15:** `backend/tests/test_email_worker_scheduler.py`, `backend/tests/test_payment_receipt_outbox.py`, `frontend/tests/account-verification.test.mjs`, `frontend/tests/password-recovery.test.mjs`.
- **MVP-16:** `frontend/lib/staging-media-storage.mjs`, `frontend/tests/staging-media-storage.test.mjs`, `frontend/tests/landing-media.integration.mjs`, `frontend/tests/rollback-staging.mjs`.
- **MVP-17:** `frontend/app/api/invoices/[id]/pay/route.js`, `frontend/app/api/invoices/[id]/send/route.js`, `frontend/tests/document-lifecycle.test.mjs`, `frontend/tests/batch-invoice.test.mjs`.
- **MVP-18:** `docs/quality/production-configuration-matrix.md`, `docs/quality/production-release-gates.md`.
- **MVP-19:** `frontend/proxy.js`, `frontend/lib/jwt.js`, `frontend/lib/provider-safety.mjs`, `backend/database_config.py`.
- **MVP-20:** `backend/tests/test_payment_scheduler_recovery.py`, `backend/tests/test_email_worker_scheduler.py`, `scripts/run-isolated-rollback.sh`, `frontend/tests/rollback-staging.mjs`.
- **MVP-21:** `frontend/lib/legal-policies.mjs`, `frontend/tests/legal-policies.test.mjs`, `frontend/tests/legal-policy.integration.mjs`, `frontend/tests/legal-policy.browser.mjs`.
- **MVP-22–MVP-24:** `docs/quality/PL-COMMERCIAL-MVP-001-execution-register.md`, `docs/quality/production-release-gates.md`, `docs/quality/provider-qualification-matrix.md`, `docs/quality/NCR-2026-12-04.md`.

## Outstanding work and estimates

Engineering ranges are rough effort after the named blocker is cleared; they exclude owner/provider wait time. Costs are not estimates of actual bills. No provider usage or production billing data was queried.

| Requirement | Priority | Exact blocker and corrective action | Engineering effort | Additional cost | Owner authorization |
|---|---|---|---|---|---|
| MVP-01 | High | No original workspace is mounted. Owner identifies it; compare source/evidence without overwriting either workspace. | 1–2 hours after access | None expected | Yes, for workspace/data access |
| MVP-02 | Release blocker | Managed workflow is failed and target is unverified. Owner confirms staging identity, allowlist, and backup evidence; then authorize bounded readiness. | 1–3 hours plus owner setup | Not estimable | Yes |
| MVP-03 | High | `.pythonlibs` has bcrypt 4.1.3 while the source lock selects 5.0.0. Refresh the managed runtime from the qualified lock after approval; rerun Python checks. | About 1 hour | No provider cost expected | Yes before managed runtime refresh |
| MVP-04 | Release blocker | Audit reports unresolved critical/high attribution mismatch plus npm/SAST/HoundDog findings. Reconcile with exact installed/SBOM data and record security-owner disposition; do not suppress. | 2–4 hours | No scan cost observed; upgrades may change cost | Yes for security-risk acceptance |
| MVP-06 | Release blocker | Current HTTP and browser checks pass, but payment scheduler and hosted pinned-baseline rollback remain deferred. Run approved scheduler/rollback qualification and final cumulative checks. | 2–4 hours after test environment is approved | Infrastructure cost unknown | Yes |
| MVP-07 | Release blocker | Managed database identity was not verified. Owner checks host, database, instance, manifest, allowlist, and backup acceptance; authorize read-only probe. | 1–2 hours plus owner setup | Not estimable | Yes |
| MVP-08 | Release blocker | Original 393-credit variance lacks a protected snapshot and ledger evidence. Owner supplies read-only evidence; reconcile without changing balances or historical rows. | 4–12 hours after evidence | Backup/storage cost unknown | Yes |
| MVP-09, MVP-11, MVP-12 | Release blocker | Stripe test credentials, signed events, async/refund/reversal records, and test receipt IDs are absent. Owner provisions test-only credentials and authorizes bounded qualification. | 3–6 hours | Not estimable until provider plan/limits are chosen | Yes |
| MVP-14 | Release blocker | Legacy wallet disposition is still unresolved. Apply the MVP-08 evidence process or obtain explicit approval for a clean launch that carries no legacy balance. | 2–8 hours depending on evidence | Not estimable | Yes |
| MVP-15 | High | No designated-inbox delivery or accepted provider IDs. Owner verifies sender/domain, restricted key, recipient, and worker controls; run inbox-only tests. | 1–3 hours | Not estimable | Yes |
| MVP-16 | High | No separate approved object-storage bucket. Owner selects an isolated test bucket and approves bounded CRUD/recovery qualification. | 2–4 hours | Storage cost unknown | Yes |
| MVP-17 | Conditional | Direct homeowner-to-professional payment/payout is not qualified. Keep it disabled unless the approved business model requires it; if required, qualify connected-account onboarding and settlement. | 4–8 hours if required | Provider/settlement cost unknown | Yes |
| MVP-18 | Release blocker | Production host, database, origins, secrets, provider modes, and spend limits are unverified. Owner selects the environment and configures values securely. | 1–2 hours after owner decisions | Not estimable | Yes |
| MVP-19 | High | Production database identity, HTTPS, and managed auth behavior are unverified. Run authenticated tests only after MVP-07 passes. | 2–4 hours | Not estimable | Yes |
| MVP-20 | Release blocker | Payment scheduler runtime, hosted recovery, monitoring, backup acceptance, and production rollback are not qualified. Owner approves the dedicated environment and monitoring plan. | 4–8 hours | Infrastructure/monitoring cost unknown | Yes |
| MVP-21 | Release blocker | Legal/business approval of policies, credit/refund terms, privacy disclosures, and support contacts is outstanding. Owner/legal reviewer approves exact published copy. | 1–3 hours review | Legal review cost unknown | Yes |
| MVP-23 | High | Evidence is recorded, but full acceptance cannot close until the blocked requirements above terminate. Rerun the cumulative set against the exact final SHA. | 2–4 hours after blockers | No additional cost expected for local tests | Yes for external gates |
| MVP-24 | Release blocker | Production promotion and commercial onboarding are not authorized. Follow the 10-step sequence in `production-release-gates.md` after every applicable gate passes. | 2–4 hours after approval | Hosting/provider cost unknown | Yes |

## Release decision

The 24-item register has **5 IMPLEMENTED AND VERIFIED**, **9 IMPLEMENTED — ACCEPTANCE OUTSTANDING**, **3 PARTIALLY IMPLEMENTED**, and **7 BLOCKED — OWNER AUTHORIZATION REQUIRED**; none is marked NOT IMPLEMENTED or NOT APPLICABLE. These are traceable register counts, not a subjective release percentage. Code-level implementation exists for 14 of 24 rows; only 5 are fully verified without an outstanding acceptance condition.

| Readiness area | Current result |
|---|---|
| Functional implementation | 14/24 rows have implementation present; 3 are partial and 7 are owner-blocked. The essential marketplace, account, policy, lead, and financial safeguards have current isolated regression coverage. |
| Isolated acceptance | Frontend 496/496; backend 96 passed/2 gated skips/46 subtests; HTTP 57/57; 15 configured cumulative groups, media/wallet checks, and dedicated phone browser passed. Payment scheduler and hosted rollback remain outstanding. |
| Financial qualification | Synthetic ledger, concurrency, refund, reversal, and 393-credit review checks passed without real writes. Historical balance reconciliation and real Stripe test-mode qualification remain outstanding. |
| Security qualification | Current scans ran; dependency attribution and npm/SAST/HoundDog findings remain open for owner/security review. No finding was suppressed. |
| Managed infrastructure readiness | Not ready: latest workflow state is FAILED, staging identity and allowlist are unverified, and no managed database probe was authorized or performed. |
| Provider readiness | Offline/mock checks passed; none of the eight integrations is qualified externally or authorized for production activation. |
| Production release | **HOLD**. No production deployment, live transaction, or provider activation is authorized. |

**Next executable work:** obtain owner-approved original-data/backup evidence and staging identity, reconcile the remaining installed bcrypt version with the source lock without restarting a managed service, and complete security disposition. Then run managed staging, signed test-mode payment/provider qualification, hosted recovery/rollback, and final exact-SHA acceptance in the documented sequence. Do not carry forward any unverified historical wallet balance.

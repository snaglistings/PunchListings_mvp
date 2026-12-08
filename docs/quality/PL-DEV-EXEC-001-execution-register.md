# PL-DEV-EXEC-001 — Execution Register (staging, Phases 2–3)

Status date: 2026-12-08. Branch `staging/active-pl-dev-exec-001` (local only; not pushed or merged).
Canonical NCR register remains `NCR-2026-12-04.md`; release gates remain HOLD (`production-release-gates.md`).
This register tracks DLC status only and does not close NCRs.

## Evidence summary (2026-12-08)

| Check | Result |
|---|---|
| Frontend suite, exact-lock deps (`npm ci`, Next 15.5.20), Node 22 (CI version) | 387/387 pass after dedicated staging Groq handling |
| Frontend suite, Node 20.20.0 (workspace runtime) | Intermittent `SIGSEGV` in VM-module test harnesses (note-ownership 10/30 isolated runs; document-delivery once). 0/30 and 0 crashes on Node 22. Node 20 experimental `vm` defect, not product code. |
| Backend offline suite (disposable mongod 127.0.0.1:42491, synthetic JWT) | Previous baseline: 68 passed, 2 skipped. Current Groq/database-config regression tests: 12/12 pass. |
| Backend import qualification, sanitized env | 13 modules import; no scheduler, no Mongo client, no threads |
| Backend deps vs `uv.lock` | Match except `numpy` (2.4.6 installed / 2.5.1 locked) and `python-jose` not installed; neither is imported by backend code. `requirements.txt` pins `bcrypt==4.1.3` but `uv.lock`/installed use 5.0.0; bcrypt not imported by backend. |
| Isolated build, Node 22 and Node 20, sanitized env (no secrets) | Pass: compiled, 121/121 static pages |
| Build-time isolation | Tripwire listeners on 27017/8001/5000/8000 recorded 0 connections; no mongod/uvicorn/next start processes spawned; build child MONGO_URL forced to blocked target |
| Trace inspection (206 `.nft.json`, 2168 traced files) | 0 traced paths under private-evidence, generated-artifacts, backups, `.env*`, acceptance, keys, attached_assets, `.git`; only outside-frontend file is root `package.json` |
| Sentinel files placed in private-evidence/, generated-artifacts/, backups/, `.env.staging.local` | Not present anywhere in `.next` |
| Client bundles | No server secret variable names in `.next/static`; only `NEXT_PUBLIC_BACKEND_URL`, `NEXT_PUBLIC_STRIPE_PK` referenced |
| Staging configuration (compared, values not read out) | APP_ENV, DB_NAME, DB_EXPECTED_HOST, DB_INSTANCE_ID, TWILIO_MODE=mock, SMS_LIVE_APPROVED=false, STRIPE_ENABLE_CASHAPP=0 match; MONGO_URL is `mongodb+srv` with credentials on the expected host and passes `databaseConfig`; manifest hash equals the release-computed hash; backup acceptance record valid |
| Dedicated staging Groq selection | The named `PunchListings-Staging-Groq` secret is present. Staging verifies it and requires both Groq enablement flags false; startup removes inherited `GROQ_API_KEY` from the child process while retaining the dedicated secret. Groq request code continues to reject staging, so this does not activate provider calls. |
| Latest isolated build and artifact inspection | Exact lockfile, Node 22: compile passed, 121/121 static pages; 206 trace manifests and 2168 files; 0 suspicious trace paths and 0 private sentinels in `.next`. |
| Runtime guard parity | Next.js `verifyReadiness` and FastAPI `verify_readiness` check identical claim id/version/provisioning id/manifest hash/settings/indexes |
| Atlas read-only probe | Passed TLS handshake and ping to `punchlistings_staging` on `pl-staging-01.ygcv3mk.mongodb.net`. Verified authenticated user `pl_staging_app` with database-scoped `readWrite` role on `punchlistings_staging` only, matching environment marker (`pl-staging-01-v1`), and only `infrastructure_checks` prior to initialization. |
| Guarded managed provisioning & Atlas initialization | Enforced `pl_staging_app` username across JS/Python config, passed 388/388 frontend tests, 13/13 backend config/Groq tests, and local disposable MongoDB integration test (58 collections, 162 indexes). Initialized `punchlistings_staging` on Atlas: 58 app collections (+ preserved `infrastructure_checks` = 59 total), 58 validators, 162 indexes, synthetic fixtures. Second run returned `already-completed` (idempotent). Both Next.js `verifyReadiness` and FastAPI `verify_readiness` passed against Atlas. |
| Primary workspace activation & startup | Activated on local branch `staging/active-pl-dev-exec-001` preserving all prior branches, preservation refs, and `private-evidence/CFG-BACKUP-001` permissions. Updated firewall-blocked packages (`next@15.5.29`, `maplibre-gl@6.21.0`, `cross-spawn@^7.1.2`; removed unused `python-jose`). Frontend 388/388 tests and production build (121/121 pages) passed. `Start application` running cleanly on ports 5000 (Next.js) and 8001 (FastAPI) against Atlas with no local `mongod`; child processes have `PunchListings-Staging-Groq` set, `GROQ_API_KEY` stripped, `GROQ_ENABLED=false`, `GROQ_MODE=mock`, `TWILIO_MODE=mock`, `SMS_LIVE_APPROVED=false`. |
| Phase 3 cumulative frontend suite after FUN-10 | Node 22: 394/394 tests passed, 0 failed on current FUN-10 source before commit. |

## Corrections made in this increment

1. `frontend/lib/jwt.js`: build failed because route modules threw at import without `JWT_SECRET`. Enforcement is deferred only during the build phase; runtime load and every sign/verify still fail closed. Regression test `jwt-build-phase.test.mjs`.
2. Test harnesses `core-endpoints` and `sms-mode` now map the provider-safety module added by the runtime-safety change.
3. `test_stripe_endpoint_lifecycle.py` regressed when the staging Stripe guard was added; it now asserts staging refusal (503, no provider lookup) and then exercises handlers in explicit development mode.
4. Staging now selects the dedicated Groq secret and ignores the inherited shared Groq key only when both live-Groq flags are false. The launcher removes the shared key from staging child processes. The staging request path remains disabled, and the managed provisioner hard block remains in place.

## DLC status

| DLC | Status | Notes |
|---|---|---|
| 01 Staging configuration | Complete offline | Dedicated staging Groq secret selected; shared key is removed from staging child processes. Both Groq live flags must remain false, and no provider call is enabled. |
| 02 Runtime safety | Complete offline | Qualified by suites above. |
| 03 Managed provisioning | Complete | Enforced `pl_staging_app` user and exact-target staging guard; qualified via unit + disposable MongoDB integration tests. |
| 04 Isolated build | Pass | Exact lockfile on Node 20 and Node 22; primary workspace build (Next 15.5.29) passed with 121/121 static pages. |
| 05 Artifact security | Pass | Latest emitted traces inspected; sentinels absent. |
| 06 Primary workspace activation | Complete | Activated on `staging/active-pl-dev-exec-001`; preserved original branches, refs, and private evidence; installed firewall-approved dependencies. |
| 07 Atlas initialization | Complete | Initialized `punchlistings_staging` (58 app collections, 58 validators, 162 indexes, synthetic fixtures; preserved `infrastructure_checks`); verified idempotency and JS + Python readiness. |
| 08 Startup / operational check | Complete | `Start application` running on ports 5000 & 8001 against Atlas; homepage renders PunchListings STAGING, `/api/industries` and `/api/services` serve Atlas fixtures, `/api/health` and `/api/credits/packages` return 200, `/api/classify-job` enforces auth (401), Groq/SMS remain disabled/mock. |
| 09 | COMPLETE. See operational evidence below. |
| 10 Application acceptance (FUN-01–20) | BLOCKED (19/20 PASS, 1 PROVIDER-BLOCKED) | FUN-01–03 and FUN-05–20 (19/20) passed live synthetic Atlas staging acceptance. FUN-04 (Guest Lead Submission) remains provider-blocked because staging prohibits live SMS/email verification delivery and correctly fails closed (`401`/`503`). Current full frontend suite: 397/397 pass. |
| 11-16 | Not started in this increment | |

## DLC-09 operational acceptance, December 8, 2026

PHASE 2 — OPERATIONAL STAGING COMPLETE. 10/10 operational checks passed.

Application checkout 23d0cfc2ae1410de1c7145d33b4db85eb1a45df7. Probe commit 4e7fd47. Launcher started before this checkout commit recorded its edits. Earlier same-checkout checks 1–4 and 8–10 cover running services, frontend and backend HTTP, synthetic Atlas data, database and provider isolation in the observed requests, and disabled scheduler.

Checks 5–7 ran directly in the primary staging shell. Login and cookie-authenticated /api/auth/me each returned HTTP 200. Exact fixture ID, email and role matched. Probe exit 0.

- 2026-12-08T19:34:37.038165+00:00 client PASS
- 2026-12-08T19:34:38.894469+00:00 pro PASS
- 2026-12-08T19:34:40.521790+00:00 admin PASS

Next gate: DLC-10, evidence for 20 synthetic business workflows. Production and live provider gates remain held.

## DLC-10 Phase 3 progress, December 8, 2026

### FUN-01 (Registration) & FUN-02 (Authentication) — COMPLETE

- **Corrections implemented:**
  1. `frontend/lib/legal-policies.mjs`: `archivePolicy` now sets required `id: p.version` and omits null `updatedAt`, fixing MongoDB Atlas JSON Schema validation error 121 on `policy_versions` that previously broke live registration.
  2. `frontend/app/api/auth/logout/route.js`: server-side session revocation via atomic `$inc: { tokenVersion: 1 }` for valid access or refresh tokens before clearing cookies.
  3. `frontend/app/api/auth/signup/route.js`: email trim/format validation, bcrypt 72-byte password bound, safe 500 error handling, and duplicate-safe `welcome_bonus` (+20) ledger upsert in `credits_transactions` for pro signups.
  4. `frontend/app/api/admin/users/[id]/route.js`: strict `status` allowlist validation, durable duplicate-safe in-app `pro_approved` notification (`dedupeKey`) alongside `approvalEmailIntent`, and `logAudit` recording on approval/privilege/status transitions.
  5. `frontend/app/api/auth/me/route.js`: safe 500 error handling.
- **Regression tests:** `frontend/tests/auth-lifecycle-approval.test.mjs` added; full Node 22 frontend suite 393/393 passed (exit 0).
- **Live Atlas staging acceptance (http://127.0.0.1:5000 against `punchlistings_staging`, exit 0):** verified policy consent enforcement (409), input validation (400), homeowner + pro registration (200), duplicate email rejection (409), pro `welcome_bonus` ledger persistence, verification status + provider fail-closed (503 `EMAIL_PROVIDER_NOT_CONFIGURED`), unauthorized approval refusal (403), invalid status refusal (400), admin `pending -> active` approval + `approvalEmailIntent` + durable `pro_approved` notification, login/me/session/refresh, server-side logout revocation (old access & refresh rejected 401), forgot-password anti-enumeration (200), legacy unbound reset token rejection (400), bound password reset + session revocation + new password login, and post-cleanup `verifyReadiness` PASS.
- **Historical continuation after FUN-01–02:** FUN-03 through FUN-20, followed by DLC-11–16; the current next item is recorded below.

### FUN-03 through FUN-09 (Homeowner, Guest, Pro, Marketplace, 5-Buyer Concurrency, Credit Accounting, Pricing) — COMPLETE

- **Corrections implemented:**
  1. `frontend/lib/lead-purchase-ledger.mjs`: idempotent replay of an already-completed lead purchase claim now accurately returns `alreadyRevealed: true` without re-debiting credits.
  2. `frontend/app/api/leads/route.js`: replaced raw `err.message` on 500 with safe generic `'Failed to load leads'`.
- **Live Atlas staging acceptance (http://127.0.0.1:5000 against `punchlistings_staging`, exit 0):**
  - **FUN-03 (Homeowner workflow):** Created job via `POST /api/leads`, edited `details` via `PATCH /api/leads/[id]` pre-unlock (200), verified post-unlock edit lock rejection.
  - **FUN-04 (Guest homeowner workflow):** Verified unauthenticated guest submission fails closed (401/503) while external email/SMS verification providers remain disabled in staging.
  - **FUN-05 (Professional workflow):** Verified pro profile + trade/service assignment via `PUT /api/pros/[id]` (200) and cross-pro ownership isolation (403).
  - **FUN-06 (Lead marketplace contact-only access):** Verified `clientPhone`/`clientEmail` redacted in `GET /api/leads` pre-unlock and disclosed only to unlocking pros on `POST /api/leads/[id]/reveal`.
  - **FUN-07 (Lead purchase limits):** Fired 6 concurrent `POST /api/leads/[id]/reveal` requests against one lead — exactly 5 succeeded (200), 6th rejected (409/410), `revealedBy.length === 5`.
  - **FUN-08 (Credit accounting):** Verified whole-number atomic debit (7 credits) for all 5 winning pros (`20 -> 13`), 0 debit for rejected 6th pro (`20`), exact balance === `credits_transactions` sum across all 6 pros, and idempotent re-reveal (`alreadyRevealed: true`, no double-charge).
  - **FUN-09 (Lead pricing):** Verified non-admin refusal (403) and admin `POST /api/admin/pricing` override (`creditCost: 7`) authoritatively applied to newly created lead.
  - Post-cleanup `verifyReadiness` PASS.

### FUN-10 (Quotes) — COMPLETE; FUN-04 remains provider-blocked

- **Correction implemented:** The client quote-review API and dashboard now support an explicit decline state, distinct from requesting modifications. Declined quotes are terminal: the professional cannot edit or redeliver them, and the client cannot approve them afterward. The event and optional reason appear in review history, and the professional receives an in-app notification.
- **Focused regression:** `frontend/tests/document-lifecycle.test.mjs` covers unauthorized decline, stale revision refusal, persisted decline/history/notification, and terminal-state protection.
- **Live Atlas staging acceptance (dedicated `punchlistings_staging`, synthetic identities only):** Created two quotes for an authenticated homeowner through the actual API; performed internal dashboard delivery (no email/SMS); verified cross-account reads and mutations are denied; completed homeowner modification request, professional revision and redelivery, homeowner acceptance, and a separate homeowner decline; verified accepted/declined state, actor/history, notification persistence, and refusal of post-decline send/edit/approve; removed synthetic records and passed `verifyReadiness`.
- **Tests:** Full Node 22 frontend suite on FUN-10 source: 394/394 passed, 0 failed. Focused document lifecycle/client projection suite: 17/17 passed.
- **Historical continuation after FUN-10:** FUN-11 (Invoices); FUN-04 remains blocked for full guest delivery/verification while external providers are disabled, and no provider activation is authorized.

### FUN-11 (Invoices) — COMPLETE

- **Live Atlas staging acceptance (dedicated `punchlistings_staging`, synthetic identities only):** Created an invoice for a purchased lead, delivered it through the internal dashboard notification path, verified only the recipient could see it, recorded homeowner approval, and marked it paid through the professional's offline payment-status action. Verified paid state and history persisted, repeat marking is idempotent, cross-account reads/payment are denied, and post-cleanup `verifyReadiness` passed. No external payment, email, or SMS provider was called.
- **Code review outcome:** No route defect demonstrated in the live lifecycle. Added a focused regression assertion that repeated payment marking returns `alreadyPaid: true` and records only one `paid` history event.
- **Historical continuation after FUN-11:** FUN-12 (Appointments); the current next item is recorded below.

### FUN-12 (Appointments) — COMPLETE

- **Live Atlas staging acceptance (dedicated `punchlistings_staging`, synthetic identities only):** Verified professional slot creation and homeowner availability, booking and slot reservation, double-booking refusal, booked-slot privacy, participant/other-account access denial, professional confirmation, the approved rule that reserved-slot appointments must be cancelled and rebooked, flexible appointment reschedule proposal and homeowner rejection, cancellation and slot release, and a second homeowner rebooking the released slot. Confirmed appointment lifecycle intent and persisted state, cleaned synthetic records, and passed `verifyReadiness`. Scheduler remains disabled; no external notifications were sent.
- **Regression coverage:** `frontend/tests/schedule-security.test.mjs` now verifies that reserved appointments cannot be rescheduled in place and cancellation releases their exact slot.
- **Historical continuation after FUN-12:** FUN-13 (Messaging); the current next item is recorded below.

### FUN-13 (Messaging) — COMPLETE

- **Live Atlas staging acceptance (dedicated `punchlistings_staging`, synthetic identities only):** Verified homeowner-created lead-linked room, homeowner message persistence, cross-account read denial, sender-ID spoof refusal, professional reply refusal with `402 unlockRequired` before lead purchase, successful pro reply after reveal, recipient read-state persistence, and post-cleanup `verifyReadiness`.
- **Provider boundary:** Chat writes only create in-app notification/email-intent records; no external message provider was activated. The tested product behavior allows the homeowner to initiate and the pro to read that lead-linked inquiry before purchase; the pro cannot reply until the lead is unlocked.
- **Code review outcome:** No defect demonstrated; existing ownership and sender checks behaved as intended. Existing core endpoint tests cover participant spoofing and message-intent privacy.
- **Historical continuation after FUN-13:** FUN-14 (Reviews); the current next item is recorded below.

### FUN-14 (Reviews) — COMPLETE

- **Live Atlas staging acceptance (dedicated `punchlistings_staging`, synthetic identities only):** Created a job, assigned a pro, completed it through the API, then submitted a 5-star homeowner review. Verified eligibility gating (no completed-job relationship, wrong role, duplicate submission), review persistence bound to the exact completed job and professional, pro rating/count summary, in-app notification, public-field redaction, and private author filtering. Removed synthetic records and passed `verifyReadiness`; no external provider was activated.
- **Code review outcome:** No defect demonstrated. Existing `frontend/tests/review-security.test.mjs` covers role, eligibility, duplicate, profile identity, and public privacy behavior.
- **Historical continuation after FUN-14:** FUN-15 (Refunds); the current next item is recorded below.

### FUN-15 (Refunds) — COMPLETE

- **Live Atlas staging acceptance (dedicated `punchlistings_staging`, synthetic identities only):** Created and purchased a synthetic lead; used synthetic-only guarantee score, engagement, and aged reveal timestamps to exercise a currently eligible `auto_full` evaluation; verified dry-run output, cross-pro denial, pro-authorized processing, exact refund amount, balance-to-ledger reconciliation, one refund transaction, applied decision, and idempotent retry. Removed every synthetic fixture and passed `verifyReadiness`. No provider or historical customer record was changed.
- **Code review outcome:** No refund defect demonstrated in the actual lifecycle. Existing isolated refund tests cover concurrent claims, interrupted fulfillment and recovery, historical evidence guards, and one-time ledger completion.
- **Historical continuation after FUN-15:** FUN-16 (Disputes); the current next item is recorded below.

### FUN-16 (Disputes) — COMPLETE

- **Demonstrated defects fixed:**
  1. Homeowner dashboard Help! modal (`frontend/app/client/dashboard/page.js`) submitted disputes without `leadId` or `proId`, causing `POST /api/disputes` to reject every submission with HTTP 400. Updated the modal to bind to an eligible matched service request and professional (with clear empty-state guidance when none exist).
  2. `POST /api/disputes` (`frontend/app/api/disputes/route.js`) accepted non-string `subject`/`description` values (such as objects) and unbounded payloads. Added `frontend/lib/dispute-validation.mjs` (`normalizeDisputeInput`) enforcing trimmed non-empty strings bounded to 128 chars for IDs, 200 chars for `subject`, and 5000 chars for `description`.
- **Focused regression & full frontend suite:** Added `frontend/tests/dispute-validation.test.mjs` (3 tests) and wired `@/lib/dispute-validation.mjs` into `frontend/tests/core-endpoints.test.mjs`. Full Node 22 frontend suite (`--experimental-vm-modules --test tests/*.test.mjs`): **397/397 pass**.
- **Live Atlas staging acceptance (dedicated `punchlistings_staging`, synthetic identities only):** Verified unlinked/non-string/oversized/unrelated-pro payloads are rejected (`400`/`404`); valid linked dispute creation trims and persists `open` status; client and pro see their disputes while outsiders receive empty list and `404` on detail; internal email metadata is redacted; non-admins receive `403` on `PATCH /api/disputes/[id]`; synthetic admin transitions `open` → `in_review` → `resolved` with `adminNote` and `resolution`, persisting timeline, `disputeEmailEvents`, and in-app notifications to both parties. Cleaned all synthetic fixtures and passed `verifyReadiness`.
- **Historical continuation after FUN-16:** FUN-17 (Admin & Moderation); the current next item is recorded below.

### FUN-17 (Admin & Moderation) — COMPLETE

- **Live Atlas staging acceptance (dedicated `punchlistings_staging`, synthetic identities only):** Verified non-admin denial (`403`) and invalid role filter rejection (`400`) on `GET /api/admin/users`; verified `subAdmin` cannot elevate roles or edit full admins (`403`); verified admin account suspension increments `tokenVersion` and immediately invalidates the prior session (`401` on `/api/auth/me`) while reactivation restores login; verified idempotent `POST /api/admin/credits` with UUID `operationId` and admin credit history; verified `subAdmin` is denied `GET /api/admin/audit-log` (`403`) while full admin reads sanitized audit records; verified forum post creation, reporting, non-moderator denial (`403`), moderator `reportedOnly=1`, `remove` (hides from public `404`, visible to moderator with `includeRemoved=1`), `restore`, `pin`, `clearReports`, and 4 flushed moderation audit records. Cleaned all synthetic fixtures and passed `verifyReadiness`.
- **Code review outcome:** No defect demonstrated. Existing admin/forum security suites cover import, export, impersonation preview, and forum audit recovery.
- **Historical continuation after FUN-17:** FUN-18 (Notifications & Preferences); the current next item is recorded below.

### FUN-18 (Notifications & Email Preferences) — COMPLETE

- **Live Atlas staging acceptance (dedicated `punchlistings_staging`, synthetic identities only):** Verified unauthenticated requests are rejected (`401`) on notification listing, mark-all-read, and email preferences; verified cross-account `userId` queries and mark-all-read are denied (`403`) and cross-account single-read returns `404`; verified unread filtering, single mark-read, mark-all-read (leaving other accounts' notifications untouched), email preference retrieval, invalid preference rejection (`400`), and toggle persistence. Cleaned all synthetic fixtures and passed `verifyReadiness`. No external email provider was activated.
- **Code review outcome:** No defect demonstrated. Existing email outbox/recovery suites cover durable outbox and preference enforcement.
- **Historical continuation after FUN-18:** FUN-19 (Legal, Profiles & Saved Records); the current next item is recorded below.

### FUN-19 (Legal, Profiles & Saved Records) — COMPLETE

- **Live Atlas staging acceptance (dedicated `punchlistings_staging`, synthetic identities only):** Verified `GET /api/legal` returns the 3 active policies; verified client profile `GET/PUT /api/client/profile` (pro denied `403`, update persists and syncs user name); verified favorites (`POST`/`GET`/`DELETE`) and moodboard (`POST` `201`/`GET`/`DELETE`) with cross-account denials (`403`); verified pro private notes (`POST`/`GET`/`DELETE`) with cross-account denials (`403`/`404`). Cleaned all synthetic fixtures and passed `verifyReadiness`.
- **Code review outcome:** No defect demonstrated. Existing profile, legal, client-private-records, and note-ownership suites cover these surfaces.
- **Historical continuation after FUN-19:** FUN-20 (Security & Authorization); the current next item is recorded below.

### FUN-20 (Security & Authorization) — COMPLETE

- **Live Atlas staging acceptance (dedicated `punchlistings_staging`, synthetic identities only):** Verified unauthenticated denials (`401`/`403`) across protected routes (`/api/auth/me`, `/api/leads`, `/api/quotes`, `/api/invoices`, `/api/disputes`, `/api/notifications`, `/api/client/profile`, `/api/admin/*`, `/api/classify-job`); verified public `GET /api/jobs` returns only `open` jobs with private contact/address fields redacted; verified `alg:none` and malformed JWTs are rejected (`401`); verified `client`, `pro`, and `subAdmin` RBAC privilege boundaries and `creditCost` forgery denial (`403`); verified staging external-provider fail-closed guards on `/api/classify-job`, `/api/credits/checkout`, and guest lead submission; verified homepage security headers (`Content-Security-Policy` with `style-src-attr 'unsafe-inline'`, `X-Content-Type-Options: nosniff`). Cleaned all synthetic fixtures and passed `verifyReadiness`.
- **DLC-10 disposition:** 19/20 workflows PASS on live staging; FUN-04 remains explicitly provider-blocked while live SMS/email delivery is disabled.
- **Next unfinished requirement:** DLC-11 (Financial Integrity & Read-Only Reconciliation), followed by DLC-12–16.

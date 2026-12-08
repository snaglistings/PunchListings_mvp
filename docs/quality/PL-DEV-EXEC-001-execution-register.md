# PL-DEV-EXEC-001 — Execution Register (staging, Phases 2–3)

Status date: 2026-12-08. Branch `staging/runtime-safety-6aff6a45` (local only; not pushed or merged).
Canonical NCR register remains `NCR-2026-12-04.md`; release gates remain HOLD (`production-release-gates.md`).
This register tracks DLC status only and does not close NCRs.

## Evidence summary (2026-12-08)

| Check | Result |
|---|---|
| Frontend suite, exact-lock deps (`npm ci`, Next 15.5.20), Node 22 (CI version) | 382/382 pass, 3 consecutive runs |
| Frontend suite, Node 20.20.0 (workspace runtime) | Intermittent `SIGSEGV` in VM-module test harnesses (note-ownership 10/30 isolated runs; document-delivery once). 0/30 and 0 crashes on Node 22. Node 20 experimental `vm` defect, not product code. |
| Backend offline suite (disposable mongod 127.0.0.1:42491, synthetic JWT) | 68 passed, 2 skipped (CI-only Groq Mongo tests on port 27017) |
| Backend import qualification, sanitized env | 13 modules import; no scheduler, no Mongo client, no threads |
| Backend deps vs `uv.lock` | Match except `numpy` (2.4.6 installed / 2.5.1 locked) and `python-jose` not installed; neither is imported by backend code. `requirements.txt` pins `bcrypt==4.1.3` but `uv.lock`/installed use 5.0.0; bcrypt not imported by backend. |
| Isolated build, Node 22 and Node 20, sanitized env (no secrets) | Pass: compiled, 121/121 static pages |
| Build-time isolation | Tripwire listeners on 27017/8001/5000/8000 recorded 0 connections; no mongod/uvicorn/next start processes spawned; build child MONGO_URL forced to blocked target |
| Trace inspection (206 `.nft.json`, 2168 traced files) | 0 traced paths under private-evidence, generated-artifacts, backups, `.env*`, acceptance, keys, attached_assets, `.git`; only outside-frontend file is root `package.json` |
| Sentinel files placed in private-evidence/, generated-artifacts/, backups/, `.env.staging.local` | Not present anywhere in `.next` |
| Client bundles | No server secret variable names in `.next/static`; only `NEXT_PUBLIC_BACKEND_URL`, `NEXT_PUBLIC_STRIPE_PK` referenced |
| Staging configuration (compared, values not read out) | APP_ENV, DB_NAME, DB_EXPECTED_HOST, DB_INSTANCE_ID, TWILIO_MODE=mock, SMS_LIVE_APPROVED=false, STRIPE_ENABLE_CASHAPP=0 match; MONGO_URL is `mongodb+srv` with credentials on the expected host and passes `databaseConfig`; manifest hash equals the release-computed hash; backup acceptance record valid |
| Runtime guard parity | Next.js `verifyReadiness` and FastAPI `verify_readiness` check identical claim id/version/provisioning id/manifest hash/settings/indexes |
| Atlas read-only probe | Refused at TLS handshake (alert 80) on 3 attempts — Atlas Network Access does not allow this workspace's egress IP |

## Corrections made in this increment

1. `frontend/lib/jwt.js`: build failed because route modules threw at import without `JWT_SECRET`. Enforcement is deferred only during the build phase; runtime load and every sign/verify still fail closed. Regression test `jwt-build-phase.test.mjs`.
2. Test harnesses `core-endpoints` and `sms-mode` now map the provider-safety module added by the runtime-safety change.
3. `test_stripe_endpoint_lifecycle.py` regressed when the staging Stripe guard was added; it now asserts staging refusal (503, no provider lookup) and then exercises handlers in explicit development mode.

## DLC status

| DLC | Status | Notes |
|---|---|---|
| 01 Staging configuration | Partially complete | All required values verified. Open: shared `GROQ_API_KEY` present in workspace; both runtimes refuse staging while any provider key is present. Owner decision required. |
| 02 Runtime safety | Complete offline | Qualified by suites above. |
| 03 Managed provisioning | Qualified offline; hard block retained | Not lifted because Atlas is unreachable and preflight needs the pre-existing `infrastructure_checks` environment marker, which could not be verified. |
| 04 Isolated build | Pass | Node 20 and Node 22, exact lockfile. |
| 05 Artifact security | Pass | Emitted traces inspected, not ignore rules. |
| 06 Primary workspace activation | Not started | The primary workspace's `frontend/node_modules` has Next 16.5.0 while the lock specifies 15.5.20; activation needs a lockfile install. |
| 07 Atlas initialization | Blocked (external) | Atlas Network Access. |
| 08–09 Startup / acceptance | Blocked | Depends on 07 and the GROQ decision. |
| 10–16 | Not started in this increment | |

# CFG-GIT-002 — Controlled Staging Workspace Alignment Report

**Authorizing authority:** Micah Rowland, Quality Engineer, System Administrator, Software Developer and Project Founder.
**Status:** Local isolated preparation branch completed and verified. Not activated in the primary workspace, not pushed, not merged, not deployed. Managed staging initialization remains **HOLD**.

---

## 1. Scope and execution boundaries

- Isolated preparation worktree: `generated-artifacts/CFG-GIT-002-alignment`
- Active primary workspace branch remains untouched on `feature/mongodb-atlas-infrastructure` at `b17a492f99ed5b98fe0174dc55b494ac851cc209` (clean).
- No application, worker, scheduler, build, migration, database connection, Atlas initialization, provider call, remote push, merge, deployment, or unapproved charge was executed.
- The resulting alignment revision is a distinct local overlay commit on top of the qualified candidate; it is **not** the unchanged qualified candidate.

---

## 2. Exact Git revisions and ancestry

- **Original preserved staging revision:** `17e64d8209d7197cf4266153cc64912fe630201f`
  - Preservation ref: `refs/preservation/staging-feature-17e64d8209d7197cf4266153cc64912fe630201f`
  - Commits reachable ahead of `origin/main`: `10`
- **Current staging revision (active primary workspace):** `b17a492f99ed5b98fe0174dc55b494ac851cc209`
  - Preservation ref: `refs/preservation/staging-b17a492f99ed5b98fe0174dc55b494ac851cc209`
  - Commits reachable ahead of `origin/main`: `12`
- **Qualified source candidate:** `344f26f1ad6cb3c6261b0dacd93a0c4a5a35981d`
  - Candidate tree: `2e6433614a57806b85aa6b2f214e71c3e5ec5abe`
  - Candidate ref: `refs/candidates/344f26f1ad6cb3c6261b0dacd93a0c4a5a35981d`
- **Local alignment branch:** `staging/aligned-344f26f1`
  - Base / merge-base with candidate: `344f26f1ad6cb3c6261b0dacd93a0c4a5a35981d` (candidate is a direct ancestor; candidate ref is unchanged).
  - Exact aligned commit SHA and tree are recorded in the terminal verification output upon committing this report.

---

## 3. Exact changed-file manifest (relative to candidate `344f26f1ad6cb3c6261b0dacd93a0c4a5a35981d`)

| Status | Path | Purpose / Provenance |
|---|---|---|
| `M` | `.gitignore` | Retains `/generated-artifacts/` and adds `/private-evidence/`. |
| `M` | `.replit` | Staging-only configuration overlay copied from `b17a492f99ed5b98fe0174dc55b494ac851cc209`. |
| `M` | `.replitignore` | Retains `/generated-artifacts/` and adds `/private-evidence/`. |
| `A` | `backend/staging_probe.py` | Byte-identical copy from `b17a492f` (`SHA-256: 6472253951d2da9fa9e6c574d364343629a079283f37b9d798ec6f1ec0e99897`); incompatible as written with candidate readiness; not executed. |
| `A` | `docs/automation/STAGING_EXECUTION.md` | Carried forward and updated for candidate `344f26f1`, `DB_EXPECTED_MANIFEST_HASH`, probe compatibility, and provisioning HOLD. |
| `A` | `docs/quality/CFG-2026-12-06.md` | Byte-identical historical provenance copy from `b17a492f` (`SHA-256: 02b2cda821bfae34f1cac6ce10dc9c2c7021a928745c19246d6aeb07b2d2a4cf`). |
| `A` | `docs/quality/MDB-atlas-release.md` | Byte-identical historical provenance copy from `b17a492f` (`SHA-256: a7c6848afe62989efb9529e521820b489a3d722206e8be16f0d7bf38669dbe6e`). |
| `A` | `docs/quality/CFG-GIT-002-alignment.md` | This persistent controlled alignment report. |

- No candidate application source file was modified.
- `frontend/scripts/database-provision-staging.mjs` remains absent.
- The original `.github/workflows/mongodb-infrastructure.yml` remains on `feature/mongodb-atlas-infrastructure` and was not copied or activated on the alignment branch.

---

## 4. Preservation and privacy verification

- Repository-local `.git/info/exclude` contains `/private-evidence/`, protecting linked worktrees prior to checkout.
- `git check-ignore` confirms both `generated-artifacts/CFG-GIT-002-alignment` and `private-evidence/CFG-BACKUP-001/CFG-BACKUP-001-acceptance.json` are ignored.
- Primary workspace `private-evidence/CFG-BACKUP-001/` retains all `10/10` files, directory modes `0700`, file modes `0600`, `0` Git-tracked files, and no copy inside the aligned worktree.
- `sha256sum -c SHA256SUMS` passed `9/9` entries (`OK`):
  - `CFG-BACKUP-001-acceptance.json`
  - `CFG-BACKUP-001-deviation-approval-executed.pdf`
  - `CFG-BACKUP-001-evidence-register.json`
  - `CFG-BACKUP-001-evidence-summary.json`
  - `CFG-BACKUP-001-final-verification-report-rev0.pdf`
  - `CFG-BACKUP-001-rev1-addendum.md`
  - `CFG-BACKUP-001-secure-retention.json`
  - `CFG-BACKUP-001-signed-approval-executed.pdf`
  - `REPLIT-SUBMISSION-INSTRUCTIONS.md`

---

## 5. Configuration safety and provider isolation verification

- **`.replit` overlay:** Removes candidate `userenv.shared` defaults for `DB_NAME`, `MONGO_URL`, `NEXT_PUBLIC_STRIPE_PK`, `RESEND_FROM_EMAIL`, `LANDING_MEDIA_BUCKET_ID`, and removes the `[objectStorage]` default bucket block. Retains `STRIPE_ENABLE_CASHAPP = "0"` in `[userenv.development]`. Preserves the existing `[workflows]` and `[nix]` sections.
- **Presence-only secret inventory (no values read or modified):**
  - Present: `APP_ENV`, `DB_NAME`, `DB_EXPECTED_HOST`, `DB_INSTANCE_ID`, `MONGO_URL`, `JWT_SECRET`, `STAGING_BACKUP_ACCEPTANCE_FILE`, `TWILIO_MODE`, `SMS_LIVE_APPROVED`, `GROQ_API_KEY`.
  - Absent: `DB_EXPECTED_MANIFEST_HASH`, `STRIPE_API_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `GOOGLE_PLACES_API_KEY`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `EMAIL_PROVIDER_ENABLED`, `EMAIL_SCHEDULER_SECRET`, `TRANSACTIONAL_EMAIL_ENABLED`, `PAYMENT_RECEIPT_EMAIL_ENABLED`, `SPOTLIGHT_SCHEDULER_SECRET`.
- **Owner-controlled configuration blockers:**
  - `GROQ_API_KEY` is present in secrets; candidate `databaseConfig` (JS) and `database_config` (Python) fail closed in `staging` when any provider key in `PROVIDERS` (including `GROQ_API_KEY`) is present. Startup is blocked until the owner resolves this via secure staging configuration.
  - `TWILIO_MODE` and `SMS_LIVE_APPROVED` secret values were not read; runtime fail-closed verification requires `TWILIO_MODE=mock` and `SMS_LIVE_APPROVED=false`.
- **Managed provisioning hard block:** Verified by invoking `provisionConfig` on the aligned worktree with static staging-shaped config and `CONFIRM_SYNTHETIC_PROVISION=true`; threw `Cumulative managed provisioning is blocked pending runtime qualification`.
- **Application state:** Stopped and unpublished; `0` matching `next dev`, `next start`, `uvicorn`, or `mongod` processes running.

---

## 6. Standalone backup acceptance validator results (aligned worktree)

Executed read-only against `generated-artifacts/CFG-GIT-002-alignment/frontend/lib/staging-provision.mjs` (`readBackupAcceptanceEvidence` only) with static staging-shaped config and dummy URI credentials (no network, no DB client, no secret read):

- **Acceptance file destination:** `/home/runner/workspace/private-evidence/CFG-BACKUP-001/CFG-BACKUP-001-acceptance.json`
- **Exit code:** `0`
- **Required:** `true`
- **Record ID:** `CFG-BACKUP-001-IR-001`
- **Digest (unchanged):** `5fd642652e6f9cbace2baa796275fa099974fff30689104d62f0847fa0c3cf83`
- **Verified at:** `2026-12-08T06:23:00.000Z`

---

## 7. Candidate-specific manifest identity (ALIGN-09)

Computed offline via candidate `expectedManifestHash` in `frontend/lib/database-config.mjs` with static target `{ mode: 'staging', name: 'punchlistings_staging', host: 'pl-staging-01.ygcv3mk.mongodb.net', instance: 'pl-staging-01-v1' }`:

- **`DB_EXPECTED_MANIFEST_HASH`:** `765784a67bbe0800d5dd432e3c15eff761e247805d4e5caeab4e9125ee1cda5c`
- **Current status:** Absent from both non-secret environment variables and Replit Secrets. Not modified during this alignment. Must be set and verified by the owner before any runtime qualification.

---

## 8. Remaining runtime and deployment qualification requirements

### 8.1 Expanded database schema and runtime readiness review (ALIGN-11)

Inspected offline from `frontend/lib/staging-schema.mjs`, `frontend/lib/database-config.mjs`, `backend/database_config.py`, `backend/server.py`, and internal worker routes (zero database access):

- **Schema footprint:** `58` application collections in `STAGING_COLLECTION_SPECS`, all `58` with `$jsonSchema` validators, and `104` explicit indexes across `45` collections.
- **Metadata and exclusions:** `1` preserved metadata collection (`infrastructure_checks`) and `3` intentionally non-provisioned excluded collections (`categories`, `demo_initialization`, `migrations`).
- **Readiness constants:** `STAGING_READINESS_CLAIM_ID = 'synthetic-readiness-v2'`, `STAGING_READINESS_VERSION = 2`, `STAGING_PROVISIONING_ID = 'pl-staging-acceptance-v1'`.
- **Dual-runtime readiness gates:** Both Next.js (`runtimeDatabaseConfig` / `verifyReadiness`) and FastAPI (`runtime_database_config` / `verify_readiness`) require:
  1. `infrastructure_checks._id = 'environment'` matching `{ environment: 'staging', database: 'punchlistings_staging', instance: 'pl-staging-01-v1' }`.
  2. `infrastructure_checks._id = 'synthetic-readiness-v2'` with `state: 'completed'`, `planVersion: 1`, `readinessVersion: 2`, `fixtureSet: 'pl-staging-acceptance-v1'`, and `manifestHash === DB_EXPECTED_MANIFEST_HASH`.
  3. Exactly one `settings` document (`id: 'global'`) with `synthetic: true` and `provisioningId: 'pl-staging-acceptance-v1'`.
  4. Required unique indexes on `users.email` and `credits_transactions.stripeSessionId` (partial filter `{$type: 'string'}`).
- **Preserved probe incompatibility (ALIGN-08):** `backend/staging_probe.py` calls `database_config()` instead of `runtime_database_config()` and therefore omits `expectedManifestHash`, which causes candidate `verify_readiness()` to fail. Requires a separately approved update before execution.
- **Workers and schedulers:**
  - Next.js internal email workers (`8` routes under `frontend/app/api/internal/*-worker/route.js`) fail closed unless `APP_ENV=production`, `NODE_ENV=production`, `EMAIL_PROVIDER_ENABLED=true`, `TRANSACTIONAL_EMAIL_ENABLED=true`, the worker-specific flag, `EMAIL_SCHEDULER_SECRET` (>=32 chars), and Resend credentials are all set.
  - FastAPI `backend/server.py` starts `AsyncIOScheduler` on startup with `weekly_spotlight` (no-op without 32+ char `SPOTLIGHT_SCHEDULER_SECRET`) and a 60-second `payment-recovery` job (`reconcile_payments` / `reconcile_reversals`, plus Stripe checkout reconciliation only if `STRIPE_API_KEY` and `STRIPE_WEBHOOK_SECRET` are set). There is no configuration flag to disable the FastAPI scheduler itself; `SPOTLIGHT_CRON_DAY` and `SPOTLIGHT_CRON_HOUR` only configure timing. Any future staging startup requires explicit qualification of this startup scheduler behavior.

### 8.2 Deployment artifact and output tracing qualification (ALIGN-12)

- `frontend/next.config.js` configures `outputFileTracingRoot: path.join(__dirname, '..')`, which sets the Next.js file-tracing root to the workspace root directory.
- No `outputFileTracingExcludes` entry is configured in `frontend/next.config.js` to explicitly exclude `private-evidence/**` or `generated-artifacts/**` from Next.js traced server artifacts.
- `.replitignore` includes `/generated-artifacts/` and `/private-evidence/`, and `.gitignore` includes both.
- Because builds and deployments are prohibited under CFG-GIT-002, actual Next.js trace manifests (`.next/**/*.nft.json`) and Replit deployment bundle contents have **not** been tested. Before any staging build or publish, a separately authorized local build/artifact inspection must verify that zero `private-evidence/` or `generated-artifacts/` files are traced or packaged.

### 8.3 Open owner gates before any activation or provisioning

1. Separate owner approval to activate `staging/aligned-344f26f1` in the primary workspace (or continue isolated review).
2. Owner-controlled configuration of `DB_EXPECTED_MANIFEST_HASH=765784a67bbe0800d5dd432e3c15eff761e247805d4e5caeab4e9125ee1cda5c`.
3. Owner-controlled resolution of `GROQ_API_KEY` presence in staging secrets and confirmation of `TWILIO_MODE=mock` / `SMS_LIVE_APPROVED=false`.
4. Separately approved update to `backend/staging_probe.py` if probe execution is desired.
5. Qualification of FastAPI startup scheduler behavior (`payment-recovery` interval job) before any staging service start.
6. Separately authorized build/output-tracing/deployment-artifact exclusion verification for `private-evidence/`.
7. Separate owner authorization to lift the managed provisioning **HOLD** and unblock/run Atlas staging initialization.

---

## 9. Nondestructive rollback procedure

Because the primary workspace was never switched off `feature/mongodb-atlas-infrastructure` and both durable preservation refs remain intact, rollback is completely nondestructive and never touches `private-evidence/`, backups, or secrets:

1. **If still in isolated preparation state (current state):**
   - Remove only the temporary preparation worktree and optional local branch while keeping all preservation and candidate refs intact:
     ```bash
     git worktree remove generated-artifacts/CFG-GIT-002-alignment
     git branch -d staging/aligned-344f26f1
     ```
   - Confirm active workspace remains on `feature/mongodb-atlas-infrastructure` at `b17a492f99ed5b98fe0174dc55b494ac851cc209` and `private-evidence/CFG-BACKUP-001/` checksums still pass `9/9`.

2. **If `staging/aligned-344f26f1` is later activated in the primary workspace and rollback is needed:**
   - Ensure all application workflows are stopped and `private-evidence/` is ignored and untouched.
   - Switch back to the preserved staging branch (no `git reset --hard`, no `git clean`):
     ```bash
     git switch feature/mongodb-atlas-infrastructure
     ```
   - Or, to inspect/restore either preserved historical point nondestructively into a new branch:
     ```bash
     git switch -c recovery/staging-b17a492f refs/preservation/staging-b17a492f99ed5b98fe0174dc55b494ac851cc209
     # or
     git switch -c recovery/staging-17e64d82 refs/preservation/staging-feature-17e64d8209d7197cf4266153cc64912fe630201f
     ```
   - Re-verify `private-evidence/CFG-BACKUP-001/SHA256SUMS` (`9/9 OK`) and `git ls-files private-evidence/` (`0` files).

# CFG-RUN-001 — Controlled Staging Runtime Safety

Assessment date: 2026-12-08  
Scope: source corrections and offline validation only  
Baseline: qualified candidate `344f26f1ad6cb3c6261b0dacd93a0c4a5a35981d`; aligned revision `6aff6a45a64f75c029b6031fbf0b07994d9321f1`  
Successor branch: `staging/runtime-safety-6aff6a45`

## Disposition

The successor contains source-level staging safeguards and focused offline tests. It is a review candidate, not an activated application or initialized database. The primary workspace branch, aligned branch, original records, backup evidence, workspace instructions, and existing `infrastructure_checks` collection were not changed. The independent CFG-BACKUP-001 acceptance remains accepted under the previously recorded owner-approved baseline; this task did not repeat that verification.

No application workflow, service, preview, build, migration, database client, provider, package installer, provisioning command, deployment, or remote Git operation was run. The staging workflow remains stopped. No actual Atlas authentication, schema creation, record write, or provider request occurred.

## Source changes

- The staging probe now uses the runtime database guard, verifies the expected manifest is configured, lazily imports Motor only for explicit execution, accepts an injected client factory for tests, and emits sanitized results. Only its fake-client tests ran.
- Groq classification now rejects every non-production runtime before database or provider work. Production still requires the existing explicit enablement, approval, and key checks.
- Stripe endpoints, Google Places import, Twilio SMS, and remote landing-media storage now check the environment’s live-provider permission before constructing or calling the provider client. Resend already required production mode, explicit email activation, and a valid sender. Existing database guards continue to refuse staging configuration that contains live provider credentials or enables Cash App or live SMS.
- Static source search found no application OAuth credential variables or runtime OAuth provider call path; `requests-oauthlib` appears only as a dependency. This is not an external-provider or full security audit.
- Staging scheduling is disabled unless both scheduler enablement and qualification flags are explicitly true. Payment recovery has its own separate enablement and qualification flags. Production and development scheduler behavior remains unchanged.
- Next output tracing excludes `private-evidence/` and `generated-artifacts/`; the existing `.replitignore` exclusions remain in place.
- Schema/readiness tests cover the reviewed 58 application collections, 58 validators, 104 indexes across 45 collections, `infrastructure_checks` metadata, and the existing exclusions for `categories`, `demo_initialization`, and `migrations`. Readiness checks include the environment/instance marker, completed matching claim and manifest, one synthetic global settings record, and required unique indexes.
- The managed-staging provisioning hard block remains unchanged. A new in-memory fake-database test exercises synthetic provisioning, deterministic fixture reconciliation, idempotent rerun, refusal of unexpected collections and foreign records, and refusal of the managed staging target. Its fake `infrastructure_checks` collection existed only in memory.

The independently recomputed manifest digest for the declared staging target (`punchlistings_staging`, `pl-staging-01.ygcv3mk.mongodb.net`, instance `pl-staging-01-v1`) is:

`765784a67bbe0800d5dd432e3c15eff761e247805d4e5caeab4e9125ee1cda5c`

The configured `DB_EXPECTED_MANIFEST_HASH` secret was not read. Its equality to this digest remains unverified and requires a secure owner-side comparison.

## Verification results

- Node offline regression suite: **67 passed, 0 failed**. It covered database configuration, candidate manifest identity, provider isolation, schema readiness, static tracing exclusions, isolated mocked provisioning, backup precondition behavior, and isolated local media-storage rules.
- Email worker regression suite: **8 passed, 0 failed** using mocked modules and a sentinel database that throws before any database or provider operation.
- Python offline regression suite: **20 passed, 0 failed** using `unittest`; it covered database readiness, provider guards, staging scheduling/payment recovery, Groq staging denial, and fake-client staging-probe behavior.
- Python syntax checks: **4 passed** for the modified backend modules.
- JavaScript module syntax checks: **3 passed** for the Google Places route, SMS utility, and landing-media storage module.
- The Next configuration test confirmed the workspace tracing root and both excluded directories. This is static configuration verification, not a completed Next build or packaged-artifact inspection.
- The managed staging hard-block test passed. No real staging provision or database identity/authentication check was performed.

The test runner emitted a Node module-type warning for the existing `industries-data.js`; it did not affect test results.

## Runtime and artifact gates

The configured `Start application` workflow was stopped and no matching application process was running at inspection. The current `start.sh` installs Python dependencies and may install frontend dependencies before starting FastAPI and Next.js; its development mode also starts a local MongoDB. Do not use that workflow as a controlled Atlas activation path. No dependencies were installed. The successor frontend has no `node_modules`, so a build was not available or attempted.

The existing build script calls Next’s build through `buildEnvironment()`, which sets `PUNCHLISTINGS_BUILD=1` and replaces the child’s Mongo URI and database name with a blocked dummy target. For a later, separately authorized offline build and packaging inspection, use a clean environment in an isolated successor worktree with dependencies already present:

```sh
cd <successor-worktree>/frontend
env -i PATH="$PATH" HOME="$HOME" npm run build
if rg -n --hidden 'private-evidence|generated-artifacts' .next; then
  echo "FAIL: private or generated workspace paths entered build output"
  exit 1
else
  echo "PASS: no excluded workspace paths found in build output"
fi
```

The build and inspection above were **not run**. A future owner-approved package review must also inspect `.next` tracing manifests and the exact deployment artifact, then stop on any private-evidence path. No deployment or publication is authorized by this report.

## Managed provisioning and startup procedure

1. Keep the current managed-staging hard block. Do not call `provisionSynthetic` with the managed staging target. The isolated in-memory regression is not evidence of Atlas initialization, account permissions, billing status, or database readiness.
2. Before any separate provisioning approval, have the owner verify the staging secret scope and compare `DB_EXPECTED_MANIFEST_HASH` securely against the digest above. Keep provider credentials out of the staging runtime; keep Twilio in mock mode, Cash App off, email delivery off, and staging scheduler/payment-recovery flags unset or false. The source guards deny live calls even if a provider key or approval flag is accidentally present.
3. Perform any future read-only Atlas identity/authentication check only under a separate owner-approved operation, after confirming the exact intended cluster, database, principal, TLS, authentication source, and cost/resource impact. This task did not connect.
4. Managed schema initialization remains blocked until the runtime qualification is complete and separately authorized. The current source intentionally rejects managed staging provisioning before any write.
5. For source activation, retain the primary and aligned branches and create a fresh worktree from `staging/runtime-safety-6aff6a45` after owner approval. Do not reset, clean, stash, merge, push, or overwrite the original workspace. The default application workflow is not a safe activation mechanism; a separate preinstalled, provider-disabled launch procedure and its approval are still required.
6. Keep the application stopped until the owner approves the exact source revision, verifies secret scoping and manifest equality, completes the isolated build/package review, and separately authorizes any managed initialization and application start.

Rollback is nondestructive: preserve this successor and create a separate fresh worktree at `refs/preservation/aligned-staging-6aff6a45`. Do not reset or clean the existing workspace or delete preservation refs. Git rollback does not undo database changes; none were made here.

## Preserved release and owner gates

- The existing CFG-BACKUP-001 acceptance and evidence remain intact and were not revalidated here.
- The original staging revision remains at `refs/preservation/staging-feature-17e64d8209d7197cf4266153cc64912fe630201f`; all ten commits unique to it versus the qualified candidate remain reachable there. The aligned revision remains at `refs/preservation/aligned-staging-6aff6a45`. Those divergent commits were not merged into this successor.
- The successor is isolated on its own local branch and has not been pushed or merged.
- `infrastructure_checks` was not accessed in any real database.
- Production release status remains **HOLD** with NCRs `005`, `011`, `014`, `019`, `028–036`, and `060–075`. This work does not close or alter those NCRs.
- Owner-side confirmation remains required for the configured manifest secret, effective provider-secret scope and non-secret staging flags, Atlas authentication/billing readiness, and separate authorization to unblock managed provisioning and start the application.

# CFG-GIT-002 — Controlled Staging Workspace Alignment

## Scope and status

This is a local, isolated preparation branch only. It was not pushed, merged, or activated in the primary workspace. No app, worker, database, provider, or workflow was started. No database connection, build, migration, or managed staging operation occurred.

## Git identity and preservation

- Qualified source candidate: `344f26f1ad6cb3c6261b0dacd93a0c4a5a35981d`
- Candidate tree: `2e6433614a57806b85aa6b2f214e71c3e5ec5abe`
- Current staging source preserved: `b17a492f99ed5b98fe0174dc55b494ac851cc209`
- Original staging source preserved: `17e64d8209d7197cf4266153cc64912fe630201f`
- Existing original preservation ref: `refs/preservation/staging-feature-17e64d8209d7197cf4266153cc64912fe630201f`
- Added current-tip preservation ref: `refs/preservation/staging-b17a492f99ed5b98fe0174dc55b494ac851cc209`
- Candidate ref: `refs/candidates/344f26f1ad6cb3c6261b0dacd93a0c4a5a35981d`
- Alignment branch: `staging/aligned-344f26f1`
- The alignment branch is based directly on the candidate. Its later local overlay commit does not change the candidate ref or either preserved staging ref.
- `git ls-remote origin` resolved through Replit's authenticated GitHub proxy and showed the exact candidate SHA on canonical repository refs. No remote push or pull-request event was made.

## Configuration and evidence protection

- `.replit` is an overlay copied from staging revision `b17a492f99ed5b98fe0174dc55b494ac851cc209`. Candidate `userenv.shared` database URI/name, public Stripe key, Resend sender, shared media bucket, Cash App enablement, and object-storage default were removed. Its workflow and Nix sections match the preserved staging configuration. Cash App remains explicitly `0` in development configuration.
- `.gitignore` and `.replitignore` both retain `/generated-artifacts/` and add `/private-evidence/`. The repository-local `.git/info/exclude` also excludes `/private-evidence/` for linked worktrees.
- The ten acceptance-package files remain only in the protected primary workspace, with directory mode `0700`, file mode `0600`, nine manifest entries verified, zero tracked private-evidence files, and no copy into the candidate worktree.
- The acceptance record was validated on both the current staging revision and the candidate using only `readBackupAcceptanceEvidence`. Record ID: `CFG-BACKUP-001-IR-001`; digest: `5fd642652e6f9cbace2baa796275fa099974fff30689104d62f0847fa0c3cf83`; verified time: `2026-12-08T06:23:00.000Z`.
- The previously authorized standalone validation exited `0` on both revisions. It was not rerun during this alignment.

## Candidate-specific manifest

The candidate's pure `expectedManifestHash` function was run offline with the staging target identity:

- Mode: `staging`
- Database: `punchlistings_staging`
- Host: `pl-staging-01.ygcv3mk.mongodb.net`
- Instance: `pl-staging-01-v1`
- Expected `DB_EXPECTED_MANIFEST_HASH`: `765784a67bbe0800d5dd432e3c15eff761e247805d4e5caeab4e9125ee1cda5c`

No database URI, credential, or database connection was used in this calculation. `DB_EXPECTED_MANIFEST_HASH` is not set in the current non-secret environment. An owner must set and verify this value separately before runtime qualification; it was not changed here.

## Preserved documents and probe

- `docs/quality/MDB-atlas-release.md` was copied byte-for-byte from staging revision `b17a492f99ed5b98fe0174dc55b494ac851cc209`; SHA-256: `a7c6848afe62989efb9529e521820b489a3d722206e8be16f0d7bf38669dbe6e`.
- `docs/quality/CFG-2026-12-06.md` was copied byte-for-byte from the same revision; SHA-256: `02b2cda821bfae34f1cac6ce10dc9c2c7021a928745c19246d6aeb07b2d2a4cf`.
- `backend/staging_probe.py` was copied byte-for-byte from the same revision; SHA-256: `6472253951d2da9fa9e6c574d364343629a079283f37b9d798ec6f1ec0e99897`.
- `docs/automation/STAGING_EXECUTION.md` was carried forward and revised for candidate 344f26f1, the new alignment branch, manifest requirement, preserved evidence, and provisioning hold.
- Candidate `backend/database_config.py` requires `expectedManifestHash` in staging readiness. The preserved `backend/staging_probe.py` calls `database_config()` rather than `runtime_database_config()` and therefore does not supply that field. It is preserved but not compatible as written; do not execute it until a separately authorized update.
- Candidate `expectedTarget` deliberately blocks managed staging, and the candidate removed `frontend/scripts/database-provision-staging.mjs`. Neither guard was removed or bypassed.
- Historical `docs/quality/CFG-2026-12-06.md` and `docs/quality/MDB-atlas-release.md` are retained as dated records, not as statements of current Atlas or credential state.
- The original `mongodb-infrastructure.yml` workflow remains on `feature/mongodb-atlas-infrastructure`. No automation file was changed or triggered.

## Local overlay file manifest

Changes relative to candidate 344f26f1:

1. `A backend/staging_probe.py` — preserved historical probe, unchanged; compatibility limitation documented.
2. `M .gitignore` — added private-evidence exclusion.
3. `M .replit` — staging configuration overlay from preserved b17a492f.
4. `M .replitignore` — added private-evidence exclusion.
5. `A docs/automation/STAGING_EXECUTION.md` — candidate-specific staging instructions.
6. `A docs/quality/CFG-2026-12-06.md` — historical provenance copy.
7. `A docs/quality/MDB-atlas-release.md` — historical provenance copy.
8. `A docs/quality/CFG-GIT-002-alignment.md` — this alignment record.

Candidate application files were otherwise left unchanged. The local alignment commit is a descendant of the exact candidate; the original candidate ref remains unchanged.

## Remaining gates

- The alignment branch remains local and inactive. Separate owner approval is required before activating or using it.
- `DB_EXPECTED_MANIFEST_HASH` must be set to the candidate-specific value above.
- The staging probe needs a separately approved compatibility update before use.
- A presence-only check found `GROQ_API_KEY` configured. Candidate staging configuration guards fail closed when provider credentials are present; startup is not qualified until the owner resolves this through secure staging configuration. No secret was read or changed, and no provider was called.
- No supported worker/scheduler-disable flag was found in the candidate configuration. The `SPOTLIGHT_CRON_DAY` and `SPOTLIGHT_CRON_HOUR` settings schedule work; they do not disable it. No worker was started, and any future startup remains blocked until worker behavior is separately qualified.
- Twilio mode and SMS approval secret values were not inspected. Their existing secret entries remain unchanged; live SMS behavior is therefore not runtime-verified.
- Candidate `.replitignore` is configured, but deployment exclusion has not been tested by a build or publish.
- Managed staging initialization remains **HOLD**. No schema or records may be created or changed until separate provisioning authorization and all runtime gates pass.

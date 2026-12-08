# PunchListings isolated staging execution

**Status:** local preparation only. The aligned branch is not active in the primary workspace. No application, worker, database, provider, or workflow was started.

## Provenance and branch boundaries

- Qualified application source: candidate commit `344f26f1ad6cb3c6261b0dacd93a0c4a5a35981d`.
- Local staging overlay branch: `staging/aligned-344f26f1`, based directly on that candidate.
- Overlay source: staging configuration and historical evidence from `b17a492f99ed5b98fe0174dc55b494ac851cc209`.
- Preserve `feature/mongodb-atlas-infrastructure`, its draft PR #9 workflow, and the existing preservation references. Do not merge or push this local alignment branch.
- Historical documents copied into the alignment branch remain unchanged. Their source provenance is recorded in `docs/quality/CFG-GIT-002-alignment.md`.

## Target and configuration contract

- Managed target, when separately authorized: Atlas host `pl-staging-01.ygcv3mk.mongodb.net`, database `punchlistings_staging`, restricted user `pl_staging_app`, instance `pl-staging-01-v1`, authentication database `admin`.
- `MONGO_URL` must remain in Replit Secrets and use `mongodb+srv`, the exact target and database path, `retryWrites=true`, `w=majority`, and `authSource=admin`. Never print or store the URI in this repository.
- Use `APP_ENV=staging`, `TWILIO_MODE=mock`, `SMS_LIVE_APPROVED=false`, and `STRIPE_ENABLE_CASHAPP=0`. Keep provider credentials, the original database, localhost database fallbacks, shared media buckets, and public/test provider defaults out of the staging overlay. No secret values were changed.
- Candidate `runtimeDatabaseConfig` requires `DB_EXPECTED_MANIFEST_HASH`. The offline candidate-specific value for the target above is `765784a67bbe0800d5dd432e3c15eff761e247805d4e5caeab4e9125ee1cda5c`. An owner must set and verify this non-secret configuration value before any future runtime qualification; it was not set here.
- The acceptance record path is `/home/runner/workspace/private-evidence/CFG-BACKUP-001/CFG-BACKUP-001-acceptance.json`. Preserve the existing secret and its owner-verified path without copying its value.
- Candidate `expectedTarget` deliberately throws for managed staging. This cumulative provisioning hard block remains intact. Do not add or restore the removed `frontend/scripts/database-provision-staging.mjs`.

## Backup acceptance and provisioning gate

The standalone backup acceptance record passed against both the current staging revision and the qualified candidate. This does not authorize Atlas initialization, application collections, indexes, fixtures, or record writes. Managed provisioning remains on HOLD until separately authorized and all runtime, identity, manifest, backup, and billing prerequisites pass.

## Preserved execution instructions and probe

- `backend/staging_probe.py` is preserved byte-for-byte from the staging source revision. It is **not compatible as written** with the candidate readiness contract: it calls `database_config()` rather than `runtime_database_config()`, so its config lacks the `expectedManifestHash` required by candidate `verify_readiness`. Do not execute it until a separately approved compatibility update is made. The probe itself creates a MongoDB client if run.
- `docs/quality/MDB-atlas-release.md` and `docs/quality/CFG-2026-12-06.md` are preserved unchanged as historical evidence, with source revision recorded in the alignment report. Their dated observations are not claims about current Atlas, credentials, or runtime state.
- Do not modify, copy into another execution configuration, or trigger the original `mongodb-infrastructure.yml` workflow. Candidate GitHub Actions remain untouched; no push or pull-request event was initiated.

## No-start and automation boundary

Do not start the Replit application, background workers, or scheduled tasks during preflight. The start workflow is not a validation command. Do not broaden network access, contact providers, change existing automation, run builds, migrations, or database probes. Publishing and deployment remain disabled and require separate owner approval.

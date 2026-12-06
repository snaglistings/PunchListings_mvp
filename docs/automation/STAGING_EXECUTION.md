# PunchListings isolated staging execution

Applies only to the separate `PunchListings_Staging` workspace and the dedicated draft PR #9 branch `feature/mongodb-atlas-infrastructure`. Preserve existing workspace configuration, uncommitted changes, and the synchronized source baseline. Do not change `main`, another PR branch, or an existing automation workflow.

## Target and isolation

- Managed target is exactly Atlas host `pl-staging-01.ygcv3mk.mongodb.net`, database `punchlistings_staging`, restricted user `pl_staging_app`, instance `pl-staging-01-v1`, authentication database `admin`.
- The managed URI must use `mongodb+srv`, `retryWrites=true`, and `w=majority`. Only the explicitly supported safe TLS/app-name options may be present. `DB_NAME` must match the URI path. Never display or store the URI outside Replit Secrets.
- Set `APP_ENV=staging`, `TWILIO_MODE=mock`, and `SMS_LIVE_APPROVED=false`. Keep `MONGO_URL` and an independent staging `JWT_SECRET` in Replit Secrets; no tracked or dotenv credential literals, blank overrides, localhost fallbacks, original database access, inherited media bucket, or production provider credentials.
- Do not start the application, background workers, or a scheduled task as part of preflight. The Replit start workflow installs/runs services and is not a verification command.
- Public egress observations do not establish a static address. Do not broaden Atlas network access; any allowlist change requires separately authorized, confirmed staging-only egress and completed credential rotation.

## Backup acceptance and provisioning gate

An owner statement alone is not independent backup evidence. Before any managed Atlas mutation, the owner must provide an independently restore-verified acceptance record through the approved secure process. The provisioner fails closed unless that evidence is complete, valid, and unchanged. The evidence must identify the original workspace/database, backup artifact, restore verification, independent verifier, and verification time; keep private backup contents out of this repository.

The provisioner revalidates exact target, database identity marker, and evidence digest immediately before every database mutation. It rejects unknown collections, non-fixture application records, incompatible indexes/validators, or modified fixtures. It preserves all `infrastructure_checks` records and never reads or copies original customer data. It creates the complete application collection/index/validator manifest plus deterministic synthetic acceptance fixtures only after every gate passes. Repeat runs verify a completed manifest; interrupted runs require explicit review/recovery through the tested claim and lease protocol.

Do not initialize the actual Atlas staging database, create application collections, or seed records until independent backup acceptance is recorded and the owner separately approves that execution. Connectivity success and collection metadata are not backup acceptance.

## Verification

Use the existing GitHub workflow only for the dedicated feature branch. Its disposable MongoDB service is the only permitted write-test target; it must remain isolated from Atlas, the original database, live providers, and customer records. Run focused configuration/provisioning regressions, collection-reference inventory, isolated integration tests, Python parity, and production compilation without database credentials. Record exact SHA, workflow run/status, exit results, and blocked requirements in the release/NCR record.

Required regressions cover exact identity and URI options, provider isolation, backup evidence rejection, readiness version parity, collection reference accounting, deterministic financial relationships, required index/validator metadata, concurrent and repeated initialization, interruption/recovery, wrong identity, simulated authorization denial, and preservation of pre-existing infrastructure/application records. No live payment, email, SMS, media, AI, or other provider action is permitted.

## Automation boundary

This file is execution guidance only. The existing GitHub workflow runs on branch pushes and matching pull requests; it is not a scheduled initializer. Do not add a schedule or modify the workflow as part of staging execution. Existing application schedulers are not release automation.

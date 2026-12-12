# Production Configuration Matrix

Status: **HOLD — owner-controlled configuration and qualification required**. This document records variable names and validation rules only. It contains no configured values, credentials, customer data, or approval to change settings or call providers.

Product source reviewed: `217ca8187a70fe0f6254a54c3703e0a40a44c86f` (`staging/active-pl-dev-exec-001`), 2026-12-12.

## Shared production runtime

| Configuration names | Source requirement | Current disposition |
|---|---|---|
| `APP_ENV`, `PUNCHLISTINGS_START_MODE`, `NODE_ENV` | All must select production mode for a production start. | Owner configuration; no production runtime started. |
| `JWT_SECRET` | At least 32 characters; never print or put in Git. | Owner-managed secret; value not inspected. |
| `APP_ORIGIN`, `CORS_ORIGINS` | Explicit HTTPS origin(s), no wildcard, credentials, path, query, or fragment. | Owner verifies production domains. |
| `MONGO_URL`, `DB_NAME`, `DB_EXPECTED_HOST`, `DB_INSTANCE_ID`, `DB_EXPECTED_MANIFEST_HASH` | Production DB name is `punchlistings_prod`; SRV host, URI path, instance identity, and expected manifest must match the reviewed deployment. Database credentials stay in the secret store. | No production database connection or value inspection performed. Provisioning and backup acceptance remain held. |
| `PRODUCTION_SCHEDULER_ENABLED`, `PRODUCTION_SCHEDULER_QUALIFIED`, `PRODUCTION_PAYMENT_RECOVERY_ENABLED`, `PRODUCTION_PAYMENT_RECOVERY_QUALIFIED` | Each capability requires its paired enablement and qualification flags. | Do not enable before separate supervisor and recovery qualification. |
| `SPOTLIGHT_CRON_DAY`, `SPOTLIGHT_CRON_HOUR`, `SPOTLIGHT_SCHEDULER_SECRET` | Optional schedule and authenticated scheduler configuration; secret must remain private. | No schedule or secret values inspected. |

## Eight provider integrations

“Not run” means no provider call occurred during this work. “Not authorized” is independent of whether a key or integration is configured.

| Integration | Names referenced by current source | Required safe state before qualification | Current release disposition |
|---|---|---|---|
| Stripe | `STRIPE_API_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_ENABLE_CASHAPP`, `CONFIRM_STRIPE_TEST_QUALIFICATION`; guards also reject inherited `STRIPE_SECRET_KEY` and `NEXT_PUBLIC_STRIPE_PK` in non-production managed targets. | Test qualification requires a test-mode key, valid test webhook secret, explicit confirmation, and Cash App disabled. | Offline/mock checks exist; no Stripe call; test-mode qualification and production activation held. |
| Resend email | `EMAIL_PROVIDER_ENABLED`, `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `CONFIRM_RESEND_INBOX_QUALIFICATION`, `QUALIFICATION_DESIGNATED_RECIPIENT`, `EMAIL_WORKER_SCHEDULER_ENABLED`, `EMAIL_WORKER_SCHEDULER_QUALIFIED`, `EMAIL_SCHEDULER_SECRET`; feature gates include `TRANSACTIONAL_EMAIL_ENABLED`, `ACCOUNT_EMAIL_ENABLED`, `GUEST_LEAD_VERIFICATION_ENABLED`, and `PAYMENT_RECEIPT_EMAIL_ENABLED`. | Production delivery requires production runtime, valid sender, approved designated inbox, and separately qualified workers; feature switches remain owner-controlled. | Mock/offline checks exist; no email sent; designated-inbox and worker qualification held. |
| Replit Object Storage | `LANDING_MEDIA_BUCKET_ID`, `LANDING_MEDIA_STORAGE_MODE`, `PRODUCTION_LANDING_MEDIA_BUCKET_ID`, `OBJECT_STORAGE_TEST_BUCKET_ID`, `CONFIRM_OBJECT_STORAGE_QUALIFICATION`. | Use an explicitly selected bucket distinct from the app and test buckets; `isolated-local` is not a live-bucket qualification. | Local media acceptance exists; no bucket upload; separate-bucket qualification held. |
| Groq classification | `GROQ_API_KEY`, `GROQ_ENABLED`, `GROQ_LIVE_APPROVED`, `GROQ_CLASSIFICATION_MODEL`, `GROQ_MAX_REQUESTS_PER_MINUTE`, `GROQ_MAX_REQUESTS_PER_USER_DAILY`, `GROQ_MAX_ATTEMPTS_DAILY`. | Production calls require production mode and both approval flags. Staging requires `GROQ_ENABLED=false` and `GROQ_LIVE_APPROVED=false`; the dedicated staging secret may be named `PunchListings-Staging-Groq` or `PunchListings_Staging_Groq`. | Mock and disabled-provider checks exist; no Groq call. Secret-name compatibility was corrected locally. Managed startup still needs owner configuration review. |
| Twilio SMS | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`, `TWILIO_MODE`, `SMS_LIVE_APPROVED`. | Keep mock mode until consent, recipient, and live-SMS qualification are separately approved. | Mock/safety checks exist; no SMS sent; live qualification held. |
| Google OAuth/OIDC | No Google OAuth/OIDC routes or configuration names are present in this product source. | Do not install OAuth credentials or flags based on another branch. First reconcile and review the isolated implementation, then run candidate-specific tests. | Incomplete in this candidate; no OAuth call or user flow qualified. |
| Google Places | `GOOGLE_PLACES_API_KEY` is read by the existing Google review-import route. | Current route has no provider-specific qualification switch or atomic usage reservation. Keep this integration unqualified until the reviewed quota/approval adapter is integrated. | Partial direct import only; route is blocked in staging but may dispatch in development/production when configured. No request was made. |
| Google Business Profile | No Business Profile routes or configuration names are present in this product source. | Do not configure credentials from a separate branch. Reconcile its owner verification, callback, scopes, and persistent association safeguards first. | Incomplete in this candidate; no Business Profile call or flow qualified. |

## Current managed-workflow observation

The managed launcher reported `development` mode while its startup log said it was using an external database. The current database guard permits development mode only with the local development database URI and names, so it rejected configuration before constructing the Mongo client. This is a configuration mismatch, not a reason to weaken the guard. The workflow was already running when observed; it was not started, stopped, or restarted by this qualification. No database was probed.

Correct the managed environment only through owner-controlled settings after confirming the target is staging. A staging start additionally requires the exact staging database identity, expected host, instance ID and manifest hash, disabled providers, completed synthetic readiness claim, and qualified settings/indexes. Do not copy production values into staging or infer a database identity from the startup log.


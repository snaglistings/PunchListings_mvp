# Transactional email draft rollout

Set APP_ORIGIN to the trusted HTTPS application origin (required for password reset even when the new sender is disabled). Set RESEND_API_KEY and RESEND_FROM_EMAIL in secrets. Keep TRANSACTIONAL_EMAIL_ENABLED=false until isolated staging validation. Templates are rendered in code, not hosted in Resend.

Implemented: 20 template definitions, welcome and password-reset triggers, metadata-only new delivery records, bounded inline retries, unique MongoDB event keys, provider idempotency keys, admin-only GET /api/admin/transactional-email (latest 100 records). Accepted means provider acceptance, not inbox delivery.

Outstanding before merge: wire remaining 17 templates to verified domain events; implement account verification lifecycle, reminder scheduler, durable outbox and recovery for interrupted sends, admin UI and verified delivery webhooks; ensure payment receipt triggers only after verified atomic settlement; review legacy logs and reset rate limits. No automatic replay of uncertain or sending rows; investigate with provider before manual recovery. Existing legacy email utility still logs message bodies. Test staging with separate database and restricted test recipients. Run node --test tests/transactional-templates.test.mjs from frontend, plus full application and concurrency tests. Do not enable in production before review.

## Phase 2 additions
Verification: signup issues hashed one-hour tokens when enabled; authenticated POST /api/auth/resend-verification; explicit confirmation at /verify-email. Existing accounts are not automatically verified. Admin-only POST /api/admin/users/{id}/approve records approval once for verified pros; admin UI wiring remains. Verification is not a global access gate. Token consumption precedes account update; interrupted requests require resend. Profile synchronization and all other email-change paths require integration review.

Reset links issued before tokenVersion binding are rejected. Concurrent reset writes use a version compare-and-set; refresh checks version. Backend and all other authentication paths still require review (security PR #1). 

Historical logs: from frontend run node scripts/redact-email-logs.mjs with explicit MONGO_URL and DB_NAME. Review dry-run counts and backup policy, then run node scripts/redact-email-logs.mjs --apply --confirm-db=YOUR_DB_NAME only after authorization. No production cleanup has been performed. Review backups and invalidate exposed outstanding tokens separately.

Tests: node --test tests/transactional-templates.test.mjs tests/auth-email-rate.test.mjs tests/auth-phase2.test.mjs. Phase 2 guards are static source assertions, not integration tests. Validate real Mongo concurrency, token expiration/replay, changed email, session revocation, approval authorization, delivery failure and resend behavior before merge. 

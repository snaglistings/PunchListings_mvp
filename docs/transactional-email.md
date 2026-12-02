# Transactional email draft rollout

Set APP_ORIGIN to the trusted HTTPS application origin (required for password reset even when the new sender is disabled). Set RESEND_API_KEY and RESEND_FROM_EMAIL in secrets. Keep TRANSACTIONAL_EMAIL_ENABLED=false until isolated staging validation. Templates are rendered in code, not hosted in Resend.

Implemented: 20 template definitions, welcome and password-reset triggers, metadata-only new delivery records, bounded inline retries, unique MongoDB event keys, provider idempotency keys, admin-only GET /api/admin/transactional-email (latest 100 records). Accepted means provider acceptance, not inbox delivery.

Outstanding before merge: wire remaining 17 templates to verified domain events; implement account verification lifecycle, reminder scheduler, durable outbox and recovery for interrupted sends, admin UI and verified delivery webhooks; ensure payment receipt triggers only after verified atomic settlement; review legacy logs and reset rate limits. No automatic replay of uncertain or sending rows; investigate with provider before manual recovery. Existing legacy email utility still logs message bodies. Test staging with separate database and restricted test recipients. Run node --test tests/transactional-templates.test.mjs from frontend, plus full application and concurrency tests. Do not enable in production before review.

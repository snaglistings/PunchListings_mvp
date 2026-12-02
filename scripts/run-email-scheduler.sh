#!/usr/bin/env bash
set -euo pipefail
: "${APP_ORIGIN:?Required}"
: "${EMAIL_SCHEDULER_SECRET:?Required}"
[[ "$APP_ORIGIN" == https://* ]] || exit 1
for path in /api/admin/appointment-reminders /api/internal/email-worker; do
 curl --fail --silent --show-error --max-time 90 -X POST -H "Authorization: Bearer $EMAIL_SCHEDULER_SECRET" "$APP_ORIGIN$path"
done

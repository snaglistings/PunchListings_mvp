#!/bin/bash
# Temporary validation entry point. Does not alter project env files or data.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
export DB_NAME="${POLICY_TEST_DB_NAME:-policy_staging_20261204_194139}"
case "$DB_NAME" in policy_staging_*) ;; *) echo 'Refusing a non-staging database' >&2; exit 1 ;; esac
# Mask providers only in this test process. dotenv does not override these
# explicit values, so old regression suites cannot send real messages/payments.
export RESEND_API_KEY='' TWILIO_ACCOUNT_SID='' TWILIO_AUTH_TOKEN='' TWILIO_FROM_NUMBER=''
export STRIPE_API_KEY='' GROQ_API_KEY='' GOOGLE_AI_API_KEY='' OPENAI_API_KEY=''
echo "Starting isolated policy staging (external message/payment providers disabled)"
exec bash "$ROOT/start.sh"

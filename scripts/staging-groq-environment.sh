#!/usr/bin/env bash
# Keep the shared Groq secret out of the staging application process. The
# dedicated staging secret remains available for the later provider gate, but
# no Groq calls are allowed while APP_ENV=staging.
punchlistings_select_staging_groq() {
  [[ "${APP_ENV:-}" == "staging" ]] || return 0
  local staging_key
  staging_key="$(printenv 'PunchListings-Staging-Groq' 2>/dev/null || true)"
  if [[ -z "$staging_key" ]]; then
    staging_key="$(printenv 'PunchListings_Staging_Groq' 2>/dev/null || true)"
  fi
  if [[ -z "$staging_key" ||
        "${GROQ_ENABLED:-}" != "false" ||
        "${GROQ_LIVE_APPROVED:-}" != "false" ]]; then
    echo "Staging Groq configuration refused; use the dedicated key with Groq disabled." >&2
    return 1
  fi
  unset GROQ_API_KEY
  unset staging_key
}

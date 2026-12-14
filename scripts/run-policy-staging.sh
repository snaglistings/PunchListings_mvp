#!/bin/bash
# Dedicated ephemeral MongoDB and loopback-only app. Never hand over the normal supervisor.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
if [[ "${CONFIRM_ISOLATED_STAGING:-}" != true ]]; then echo 'Set CONFIRM_ISOLATED_STAGING=true in a disposable checkout' >&2; exit 1; fi
if [[ "${POLICY_TEST_DB_NAME:-policy_staging_ephemeral}" != policy_staging_* ]]; then echo 'Refusing non-staging database name' >&2; exit 1; fi
if [[ "${RUN_ADMIN_PHONE_CORRECTION_BROWSER_ONLY:-}" == true && "${RUN_STAGING_ACCEPTANCE:-}" != true ]]; then
  echo 'Admin phone-correction acceptance requires RUN_STAGING_ACCEPTANCE=true' >&2
  exit 1
fi
if [[ "${RUN_ADMIN_PHONE_CORRECTION_BROWSER_ONLY:-}" == true && "${ISOLATED_MONGO_REPLICA_SET:-}" != true ]]; then
  echo 'Admin phone-correction acceptance requires ISOLATED_MONGO_REPLICA_SET=true' >&2
  exit 1
fi
APP_PORT="${PUNCHLISTINGS_ISOLATED_APP_PORT:-5000}"
BACKEND_PORT="${PUNCHLISTINGS_ISOLATED_BACKEND_PORT:-8001}"
MONGO_PORT=42491
NIX_PLAYWRIGHT_CHROMIUM=$(find /nix/store -maxdepth 4 -type f -path '*/chrome-linux/chrome' -print -quit 2>/dev/null || true)
# Refuse to start if any selected isolated-service port is already in use.
python3 - "$APP_PORT" "$BACKEND_PORT" "$MONGO_PORT" <<'PY'
import socket
import sys
ports = [int(value) for value in sys.argv[1:]]
if any(port < 1024 or port > 65535 for port in ports) or len(set(ports)) != len(ports):
    raise SystemExit('Refusing invalid or duplicate isolated service ports')
for port in ports:
    with socket.socket() as s:
        s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try: s.bind(('127.0.0.1',port))
        except OSError: raise SystemExit(f'Refusing occupied port {port}')
PY
for cmd in mongod node npm python3 setsid; do command -v "$cmd" >/dev/null || { echo "Missing staging prerequisite: $cmd" >&2; exit 1; }; done
# A disposable checkout must not carry runtime secrets or deployment config.
for dir in "$ROOT" "$ROOT/frontend" "$ROOT/backend"; do
  for name in .env .env.local .env.production .env.production.local .env.development .env.development.local; do
    if [[ -e "$dir/$name" ]]; then echo 'Refusing checkout containing runtime dotenv files' >&2; exit 1; fi
  done
done
umask 077
RUN=$(mktemp -d "${TMPDIR:-/tmp}/punchlistings-staging.XXXXXXXX")
mkdir "$RUN/db"
DB_NAME="policy_staging_$(date -u +%Y%m%d%H%M%S)_$$"
JWT_SECRET=$(python3 -c 'import secrets;print(secrets.token_hex(48))')
# Use an explicit environment allowlist: inherited provider, cloud and DB credentials
# cannot reach either runtime. Do not use the normal supervisor or data directory.
safe=(env -i "PATH=$PATH" "HOME=$RUN" "TMPDIR=$RUN" "LANG=C.UTF-8"
 "DB_NAME=$DB_NAME" "MONGO_URL=mongodb://127.0.0.1:$MONGO_PORT/$DB_NAME"
 "JWT_SECRET=$JWT_SECRET" "APP_ENV=isolated" "APP_ORIGIN=http://127.0.0.1:$APP_PORT" "BACKEND_URL=http://127.0.0.1:$BACKEND_PORT"
 "CONFIRM_ISOLATED_STAGING=true" "REACT_APP_BACKEND_URL=http://127.0.0.1:$APP_PORT" "LANDING_MEDIA_STORAGE_MODE=isolated-local" "TWILIO_MODE=mock" "SMS_LIVE_APPROVED=false" "EMAIL_PROVIDER_ENABLED=false" "GROQ_ENABLED=false" "GROQ_LIVE_APPROVED=false" "GROQ_MODE=mock" "RESEND_API_KEY=" "STRIPE_API_KEY=" "STRIPE_SECRET_KEY="
 "STRIPE_WEBHOOK_SECRET=" "GROQ_API_KEY=" "OPENAI_API_KEY=" "GOOGLE_AI_API_KEY="
 "ENABLE_REACT19_TEST_HARNESS=true" "PLAYWRIGHT_CHROMIUM_EXECUTABLE=$NIX_PLAYWRIGHT_CHROMIUM")
PIDS=()
cleanup(){
 trap - EXIT INT TERM
 for pid in "${PIDS[@]}"; do kill -TERM -- "-$pid" 2>/dev/null || true; done
 for pid in "${PIDS[@]}"; do wait "$pid" 2>/dev/null || true; done
 echo "Isolated staging stopped; private data/logs retained at $RUN"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
MONGOD_ARGS=(--bind_ip 127.0.0.1 --port "$MONGO_PORT" --dbpath "$RUN/db" --logpath "$RUN/mongo.log")
if [[ "${ISOLATED_MONGO_REPLICA_SET:-}" == true ]]; then MONGOD_ARGS+=(--replSet pl-isolated); fi
setsid "${safe[@]}" mongod "${MONGOD_ARGS[@]}" >"$RUN/mongo-console.log" 2>&1 &
PIDS+=("$!")
# Confirm our child remains alive as well as checking the dedicated listener.
for i in $(seq 1 30); do
 kill -0 "${PIDS[0]}" 2>/dev/null || { echo 'Isolated MongoDB exited'; exit 1; }
 if python3 -c "import socket; s=socket.create_connection(('127.0.0.1',$MONGO_PORT),.3);s.close()" 2>/dev/null; then break; fi
 if [[ "$i" == 30 ]]; then echo 'Isolated MongoDB unavailable'; exit 1; fi
 sleep 1
done
if [[ "${ISOLATED_MONGO_REPLICA_SET:-}" == true ]]; then
  (cd "$ROOT/frontend"; "${safe[@]}" node --experimental-default-type=module scripts/initialize-isolated-replica.mjs)
fi
(cd "$ROOT/frontend"; "${safe[@]}" node --experimental-default-type=module scripts/initialize-isolated-demo.mjs)
(cd "$ROOT/backend"; exec setsid "${safe[@]}" python3 -m uvicorn server:app --host 127.0.0.1 --port "$BACKEND_PORT") >"$RUN/backend.log" 2>&1 &
PIDS+=("$!")
(cd "$ROOT/frontend"; exec setsid "${safe[@]}" npm run start -- -H 127.0.0.1 -p "$APP_PORT") >"$RUN/frontend.log" 2>&1 &
PIDS+=("$!")
echo "Isolated staging starting: $DB_NAME; logs at $RUN; use preinstalled dependencies and a production build."
# Stop all isolated services on any child failure; never restart a production service.
if [[ "${RUN_STAGING_ACCEPTANCE:-}" == true ]]; then
  for i in $(seq 1 90); do
    for pid in "${PIDS[@]}"; do kill -0 "$pid" 2>/dev/null || { echo 'Staging service exited'; exit 1; }; done
    if curl -fsS --max-time 5 "http://127.0.0.1:$APP_PORT/api/ready" >/dev/null && curl -fsS --max-time 5 "http://127.0.0.1:$BACKEND_PORT/openapi.json" >/dev/null; then break; fi
    if [[ "$i" == 90 ]]; then echo 'Staging readiness timed out'; exit 1; fi
    sleep 2
  done
  (cd "$ROOT/frontend"; "${safe[@]}" "STAGING_BROWSER_FIXTURE=$RUN/browser-fixture.json" node --experimental-default-type=module scripts/staging-fixture.mjs)
  if [[ "${RUN_ADMIN_PHONE_CORRECTION_BROWSER_ONLY:-}" == true ]]; then
    (cd "$ROOT/frontend"; "${safe[@]}" "STAGING_BROWSER_FIXTURE=$RUN/browser-fixture.json" node --experimental-default-type=module scripts/admin-phone-correction-fixture.mjs)
    (cd "$ROOT/frontend"; "${safe[@]}" "PLAYWRIGHT_BROWSERS_PATH=$ROOT/.staging-browsers" "STAGING_BROWSER_FIXTURE=$RUN/browser-fixture.json" node tests/admin-phone-correction.browser.mjs)
    echo 'Isolated admin phone-correction browser acceptance passed'
    exit 0
  fi
  if [[ "${RUN_REACT19_BROWSER_ONLY:-}" == true ]]; then
    set +e
    (cd "$ROOT/frontend"; "${safe[@]}" "PLAYWRIGHT_BROWSERS_PATH=$ROOT/.staging-browsers" "STAGING_BROWSER_FIXTURE=$RUN/browser-fixture.json" node tests/react19-dashboards.browser.mjs)
    dashboard_browser_status=$?
    set -e
    echo "React 19 dashboard browser exit=$dashboard_browser_status"
    [[ "$dashboard_browser_status" == 0 ]]
    exit $?
  fi
  if [[ "${RUN_ACCOUNT_VERIFICATION_BROWSER_ONLY:-}" == true ]]; then
    set +e
    (cd "$ROOT/frontend"; "${safe[@]}" "PLAYWRIGHT_BROWSERS_PATH=$ROOT/.staging-browsers" "STAGING_BROWSER_FIXTURE=$RUN/browser-fixture.json" node tests/auth.browser.mjs)
    auth_browser_status=$?
    set -e
    echo "Account-verification browser exit=$auth_browser_status"
    [[ "$auth_browser_status" == 0 ]]
    exit $?
  fi
  if [[ "${RUN_MARKETPLACE_BROWSER_ONLY:-}" == true ]]; then
    set +e
    (cd "$ROOT/frontend"; "${safe[@]}" "PLAYWRIGHT_BROWSERS_PATH=$ROOT/.staging-browsers" "STAGING_BROWSER_FIXTURE=$RUN/browser-fixture.json" node tests/marketplace.browser.mjs)
    marketplace_browser_status=$?
    set -e
    echo "Marketplace browser exit=$marketplace_browser_status"
    [[ "$marketplace_browser_status" == 0 ]]
    exit $?
  fi
  if [[ "${RUN_POLICY_BROWSER_ONLY:-}" == true ]]; then
    (cd "$ROOT/frontend"; "${safe[@]}" "PLAYWRIGHT_BROWSERS_PATH=$ROOT/.staging-browsers" "STAGING_BROWSER_FIXTURE=$RUN/browser-fixture.json" node tests/legal-policy.browser.mjs)
    exit $?
  fi
  set +e
  BACKEND_TARGETS=()
  for path in "$ROOT"/backend/tests/test_*.py; do
    case "$(basename "$path")" in
      test_auto_match_photos.py|test_session9_features.py|test_session10_features.py|test_session11_send_docs.py)
        continue
        ;;
    esac
    BACKEND_TARGETS+=("backend/tests/$(basename "$path")")
  done
  echo 'Running non-HTTP backend suites; isolated HTTP suites run separately on loopback port 5001'
  # These non-HTTP suites do not contact the app; retain the conftest's CI sentinel URL.
  (cd "$ROOT"; "${safe[@]}" "REACT_APP_BACKEND_URL=http://127.0.0.1:5000" python3 -m pytest "${BACKEND_TARGETS[@]}" -v)
  backend_status=$?
  (cd "$ROOT/frontend"; "${safe[@]}" "PLAYWRIGHT_BROWSERS_PATH=$ROOT/.staging-browsers" "STAGING_BROWSER_FIXTURE=$RUN/browser-fixture.json" node tests/auth.browser.mjs)
  auth_browser_status=$?
  (cd "$ROOT/frontend"; "${safe[@]}" "PLAYWRIGHT_BROWSERS_PATH=$ROOT/.staging-browsers" "STAGING_BROWSER_FIXTURE=$RUN/browser-fixture.json" node tests/react19-dashboards.browser.mjs)
  dashboard_browser_status=$?
  (cd "$ROOT/frontend"; "${safe[@]}" node --experimental-vm-modules tests/legal-policy.integration.mjs)
  policy_integration_status=$?
  (cd "$ROOT/frontend"; "${safe[@]}" "PLAYWRIGHT_BROWSERS_PATH=$ROOT/.staging-browsers" "STAGING_BROWSER_FIXTURE=$RUN/browser-fixture.json" node tests/legal-policy.browser.mjs)
  browser_status=$?
  (cd "$ROOT/frontend"; "${safe[@]}" "PLAYWRIGHT_BROWSERS_PATH=$ROOT/.staging-browsers" node tests/calendar-reminder.browser.mjs)
  reminder_browser_status=$?
  (cd "$ROOT/frontend"; "${safe[@]}" "STAGING_RECOVERY_FIXTURE=$RUN/calendar-recovery.json" node tests/calendar-staging.mjs)
  calendar_status=$?
  (cd "$ROOT/frontend"; "${safe[@]}" "PLAYWRIGHT_BROWSERS_PATH=$ROOT/.staging-browsers" "STAGING_BROWSER_FIXTURE=$RUN/browser-fixture.json" node tests/marketplace.browser.mjs)
  marketplace_browser_status=$?
  (cd "$ROOT/frontend"; "${safe[@]}" "PLAYWRIGHT_BROWSERS_PATH=$ROOT/.staging-browsers" node tests/landing-media.browser.mjs)
  media_status=$?
  (cd "$ROOT/frontend"; "${safe[@]}" node tests/referral-staging.mjs)
  referral_status=$?
  (cd "$ROOT/frontend"; "${safe[@]}" node tests/referral-runtime-staging.mjs)
  referral_runtime_status=$?
  payment_runtime_status=DEFERRED
  echo 'DEFERRED: actual payment scheduler qualification remains owner-controlled; isolated mode intentionally keeps recovery disabled'
  (cd "$ROOT/frontend"; "${safe[@]}" node --experimental-vm-modules tests/refund-staging.mjs)
  refund_status=$?
  (cd "$ROOT/frontend"; "${safe[@]}" node tests/refund-runtime-staging.mjs)
  refund_runtime_status=$?
  (cd "$ROOT/frontend"; "${safe[@]}" node tests/admin-adjustment-staging.mjs)
  adjustment_status=$?
  # Offline recovery must run only after both app writers have stopped, with Mongo still running.
  for pid in "${PIDS[@]:1}"; do kill -TERM -- "-$pid" 2>/dev/null || true; done
  for pid in "${PIDS[@]:1}"; do wait "$pid" 2>/dev/null || true; done
  recovery_status=1
  if [[ "$calendar_status" == 0 ]]; then
    (cd "$ROOT/frontend"; "${safe[@]}" "STAGING_RECOVERY_FIXTURE=$RUN/calendar-recovery.json" node tests/calendar-recovery-staging.mjs)
    recovery_status=$?
  fi
  set -e
  echo "Non-HTTP backend exit=$backend_status; auth browser exit=$auth_browser_status; dashboard browser exit=$dashboard_browser_status; marketplace browser exit=$marketplace_browser_status; reminder browser exit=$reminder_browser_status; policy integration exit=$policy_integration_status; policy browser exit=$browser_status; calendar exit=$calendar_status; recovery exit=$recovery_status; media browser exit=$media_status; referral exit=$referral_status; referral runtime exit=$referral_runtime_status; payment runtime disposition=$payment_runtime_status; refund exit=$refund_status; refund runtime exit=$refund_runtime_status; administrator adjustment exit=$adjustment_status"
  [[ "$reminder_browser_status" == 0 && "$marketplace_browser_status" == 0 && "$backend_status" == 0 && "$auth_browser_status" == 0 && "$dashboard_browser_status" == 0 && "$policy_integration_status" == 0 && "$browser_status" == 0 && "$calendar_status" == 0 && "$recovery_status" == 0 && "$media_status" == 0 && "$referral_status" == 0 && "$referral_runtime_status" == 0 && "$refund_status" == 0 && "$refund_runtime_status" == 0 && "$adjustment_status" == 0 ]]
else
  wait -n "${PIDS[@]}"
fi

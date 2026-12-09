#!/usr/bin/env bash
# Run the four legacy HTTP suites against an isolated worktree, local MongoDB,
# and loopback-only application ports without taking over operational staging.
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
MONGOD_BIN=${MONGOD_BIN:-$(command -v mongod || true)}
if [[ "${CONFIRM_ISOLATED_STAGING:-}" != true ||
      "${PUNCHLISTINGS_LOCAL_ISOLATED_HTTP_TESTS:-}" != true ]]; then
  echo 'Explicit local isolated HTTP-test confirmation required' >&2
  exit 1
fi
if [[ "${GITHUB_ACTIONS:-}" == true ]]; then
  echo 'Local isolated HTTP runner cannot impersonate hosted CI' >&2
  exit 1
fi
if [[ ! -x "$MONGOD_BIN" ]]; then
  echo 'An existing local mongod binary is required; no installer will be run' >&2
  exit 1
fi
[[ -x "$ROOT/.pythonlibs/bin/uvicorn" ]] || {
  echo 'Existing workspace uvicorn dependency is required' >&2
  exit 1
}
[[ -d "$ROOT/frontend/node_modules/next" && -d "$ROOT/frontend/node_modules/mongodb" ]] || {
  echo 'Existing frontend dependencies are required' >&2
  exit 1
}
command -v uv >/dev/null || { echo 'Existing uv executable is required' >&2; exit 1; }
command -v setsid >/dev/null || { echo 'Existing setsid executable is required' >&2; exit 1; }
command -v curl >/dev/null || { echo 'Existing curl executable is required' >&2; exit 1; }
command -v python3 >/dev/null || { echo 'Existing python3 executable is required' >&2; exit 1; }

# Use ports separate from the managed staging workflow (5000/8001). Bind checks
# fail before creating a DB or worktree and never signal an existing listener.
python3 - <<'PY'
import socket
for port in (42491, 5001, 8002):
    with socket.socket() as sock:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            sock.bind(("127.0.0.1", port))
        except OSError:
            raise SystemExit(f"Required isolated loopback port {port} is already occupied")
PY

umask 077
RUN=$(mktemp -d /tmp/punchlistings-http.XXXXXXXX)
chmod 700 "$RUN"
CHECKOUT="$RUN/source"
DB_NAME="policy_staging_http_$$"
MONGO_URL="mongodb://127.0.0.1:42491/$DB_NAME"
JWT_SECRET=$(python3 -c 'import secrets; print(secrets.token_hex(48))')
MONGO_PID=''
BACKEND_PID=''
FRONTEND_PID=''
PYTEST_PID=''

stop_group() {
  local pid=${1:-} group_members=''
  [[ -n "$pid" ]] || return 0
  group_members=$(ps -eo pgid=,sid= | awk -v target="$pid" '
    $1 == target { count++; if ($2 != target) invalid=1 }
    END { if (count && !invalid) print count }
  ')
  if [[ -z "$group_members" ]]; then
    wait "$pid" 2>/dev/null || true
    return 0
  fi
  if kill -0 "$pid" 2>/dev/null; then
    local leader_group leader_session
    leader_group=$(ps -o pgid= -p "$pid" | tr -d ' ')
    leader_session=$(ps -o sid= -p "$pid" | tr -d ' ')
    [[ "$leader_group" == "$pid" && "$leader_session" == "$pid" ]] || {
      echo "Refusing to signal unverified isolated process group $pid" >&2
      return 1
    }
  fi
  [[ "$group_members" =~ ^[0-9]+$ ]] || {
    echo "Refusing to signal unverified isolated process group $pid" >&2
    return 1
  }
  kill -TERM -- "-$pid" 2>/dev/null || true
  for _ in $(seq 1 40); do
    if ! ps -eo pgid= | awk -v target="$pid" '$1 == target { found=1 } END { exit !found }'; then
      wait "$pid" 2>/dev/null || true
      return 0
    fi
    sleep 0.25
  done
  # The PID and PGID were checked above; escalate only this runner's group.
  kill -KILL -- "-$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
}

cleanup() {
  local status=$?
  trap - EXIT INT TERM
  stop_group "$PYTEST_PID" || status=1
  stop_group "$FRONTEND_PID" || status=1
  stop_group "$BACKEND_PID" || status=1
  stop_group "$MONGO_PID" || status=1
  case "$RUN" in
    /tmp/punchlistings-http.*) rm -rf -- "$RUN" ;;
    *) echo 'Refusing to remove unexpected temporary path' >&2; status=1 ;;
  esac
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

REVISION=$(git -C "$ROOT" rev-parse HEAD)
mkdir "$CHECKOUT"
git -C "$ROOT" archive --format=tar "$REVISION" | tar -xf - -C "$CHECKOUT"
for tree in "$CHECKOUT" "$CHECKOUT/frontend" "$CHECKOUT/backend"; do
  for name in .env .env.local .env.production .env.production.local .env.development .env.development.local; do
    [[ ! -e "$tree/$name" ]] || {
      echo 'Runtime dotenv file found in isolated worktree; refusing HTTP run' >&2
      exit 1
    }
  done
done
# Carry only this run's uncommitted harness safeguards into the detached
# worktree. The active worktree and all unrelated changes remain untouched.
cp "$ROOT/backend/staging_runtime_safety.py" "$CHECKOUT/backend/staging_runtime_safety.py"
cp "$ROOT/backend/tests/conftest.py" "$CHECKOUT/backend/tests/conftest.py"
cp "$ROOT/backend/tests/test_staging_runtime_safety.py" "$CHECKOUT/backend/tests/test_staging_runtime_safety.py"
ln -s "$ROOT/frontend/node_modules" "$CHECKOUT/frontend/node_modules"
mkdir "$RUN/db"

# All app/test processes get a fresh allowlisted environment. No Replit
# secrets, dotenv variables, provider credentials, or host proxy settings pass.
SAFE_PATH="$ROOT/.pythonlibs/bin:$PATH"
SAFE_ENV=(
  env -i
  "PATH=$SAFE_PATH"
  "HOME=$RUN"
  "TMPDIR=$RUN"
  "LANG=C.UTF-8"
  "APP_ENV=isolated"
  "CONFIRM_ISOLATED_STAGING=true"
  "PUNCHLISTINGS_LOCAL_ISOLATED_HTTP_TESTS=true"
  "DB_NAME=$DB_NAME"
  "MONGO_URL=$MONGO_URL"
  "JWT_SECRET=$JWT_SECRET"
  "APP_ORIGIN=http://127.0.0.1:5001"
  "REACT_APP_BACKEND_URL=http://127.0.0.1:5001"
  "BACKEND_URL=http://127.0.0.1:8002"
  "CORS_ORIGINS=*"
  "TWILIO_MODE=mock"
  "SMS_LIVE_APPROVED=false"
  "EMAIL_PROVIDER_ENABLED=false"
  "GROQ_ENABLED=false"
  "GROQ_LIVE_APPROVED=false"
  "GROQ_MODE=mock"
  "STRIPE_ENABLE_CASHAPP=0"
  "LANDING_MEDIA_STORAGE_MODE=isolated-local"
  "UV_CACHE_DIR=/home/runner/.cache/uv"
)

(cd "$RUN" && exec setsid "$MONGOD_BIN" --dbpath "$RUN/db" --bind_ip 127.0.0.1 --port 42491) \
  >"$RUN/mongod.log" 2>&1 &
MONGO_PID=$!

mongo_ready=false
for _ in $(seq 1 40); do
  if (cd "$CHECKOUT/frontend" && "${SAFE_ENV[@]}" node --input-type=module -e '
    import {MongoClient} from "mongodb";
    const client = new MongoClient(process.env.MONGO_URL, {serverSelectionTimeoutMS: 300});
    try { await client.connect(); await client.db(process.env.DB_NAME).command({ping: 1}); process.exitCode = 0; }
    catch { process.exitCode = 1; }
    finally { await client.close().catch(() => {}); }
  ' >/dev/null 2>&1); then
    mongo_ready=true
    break
  fi
  sleep 0.25
done
[[ "$mongo_ready" == true ]] || {
  echo 'Disposable local MongoDB did not become ready' >&2
  tail -n 60 "$RUN/mongod.log" >&2 || true
  exit 1
}

(cd "$CHECKOUT/frontend" && "${SAFE_ENV[@]}" node scripts/initialize-isolated-demo.mjs)

(cd "$CHECKOUT/backend" && exec setsid "${SAFE_ENV[@]}" "$ROOT/.pythonlibs/bin/uvicorn" \
  server:app --host 127.0.0.1 --port 8002) >"$RUN/backend.log" 2>&1 &
BACKEND_PID=$!
(cd "$CHECKOUT/frontend" && exec setsid "${SAFE_ENV[@]}" npm run dev -- -H 127.0.0.1 -p 5001) \
  >"$RUN/frontend.log" 2>&1 &
FRONTEND_PID=$!

ready=false
for _ in $(seq 1 90); do
  if curl --noproxy '*' -fsS --max-time 3 http://127.0.0.1:8002/api/credits/packages >/dev/null 2>&1 &&
     curl --noproxy '*' -fsS --max-time 5 http://127.0.0.1:5001/api/legal >/dev/null 2>&1; then
    ready=true
    break
  fi
  sleep 1
done
if [[ "$ready" != true ]]; then
  echo 'Isolated app readiness failed; bounded startup logs follow' >&2
  tail -n 80 "$RUN/backend.log" "$RUN/frontend.log" >&2 || true
  exit 1
fi

echo "Running four HTTP suites against isolated DB $DB_NAME on loopback port 5001"
set +e
(cd "$CHECKOUT" && exec setsid "${SAFE_ENV[@]}" uv run --offline --no-project \
  --with-requirements "$CHECKOUT/backend/requirements.txt" -- python -m pytest -q \
  backend/tests/test_auto_match_photos.py \
  backend/tests/test_session9_features.py \
  backend/tests/test_session10_features.py \
  backend/tests/test_session11_send_docs.py) >"$RUN/pytest.log" 2>&1 &
PYTEST_PID=$!
wait "$PYTEST_PID"
TEST_STATUS=$?
set -e
tail -n 100 "$RUN/pytest.log"
if [[ "$TEST_STATUS" -ne 0 ]]; then
  echo "Isolated HTTP suite exit status: $TEST_STATUS" >&2
  tail -n 80 "$RUN/backend.log" "$RUN/frontend.log" >&2 || true
  exit "$TEST_STATUS"
fi
echo 'PASS: all four deferred HTTP suites completed against disposable local MongoDB; cleanup follows.'

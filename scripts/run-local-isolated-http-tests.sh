#!/usr/bin/env bash
# Run isolated HTTP, landing-media, and wallet-variance checks against local
# MongoDB and loopback-only application ports without taking over staging.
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
TEST_SCOPE=${PUNCHLISTINGS_LOCAL_HTTP_TEST_SCOPE:-all}
FAILURE_INJECTION=${PUNCHLISTINGS_LOCAL_HTTP_FAILURE_INJECTION:-}
PAUSE_AFTER_READY=${PUNCHLISTINGS_LOCAL_HTTP_PAUSE_AFTER_READY:-}
FRONTEND_MODE=${PUNCHLISTINGS_LOCAL_HTTP_FRONTEND_MODE:-production}
case "$TEST_SCOPE" in
  all|share-invoice-render|media-lifecycle) ;;
  *) echo 'Unsupported local isolated HTTP test scope' >&2; exit 1 ;;
esac
case "$FRONTEND_MODE" in
  production|development) ;;
  *) echo 'Unsupported local isolated HTTP frontend mode' >&2; exit 1 ;;
esac
case "$PAUSE_AFTER_READY" in
  ''|true) ;;
  *) echo 'Unsupported local isolated HTTP readiness pause' >&2; exit 1 ;;
esac
case "$FAILURE_INJECTION" in
  ''|landing-media|frontend-startup) ;;
  *) echo 'Unsupported local isolated HTTP failure injection' >&2; exit 1 ;;
esac
if [[ "$FAILURE_INJECTION" == landing-media && "$TEST_SCOPE" != media-lifecycle ]]; then
  echo 'Landing-media failure injection requires the media-lifecycle scope' >&2
  exit 1
fi
if [[ "$FAILURE_INJECTION" == frontend-startup && "$TEST_SCOPE" != share-invoice-render ]]; then
  echo 'Frontend-startup failure injection requires the share-invoice-render scope' >&2
  exit 1
fi
if [[ "$TEST_SCOPE" == all || "$TEST_SCOPE" == media-lifecycle ]]; then
  command -v ffmpeg >/dev/null || {
    echo 'The local media acceptance scope requires an existing ffmpeg binary' >&2
    exit 1
  }
fi
if [[ ! -x "$MONGOD_BIN" ]]; then
  echo 'An existing local mongod binary is required; no installer will be run' >&2
  exit 1
fi
[[ -x "$ROOT/.pythonlibs/bin/python3" ]] || {
  echo 'Existing workspace python3 dependency runtime is required' >&2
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
MEDIA_TMPDIR=$(mktemp -d "$RUN/punchlistings-staging.XXXXXXXX")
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
  if [[ "$status" -ne 0 ]]; then
    echo 'Isolated HTTP run failed; bounded service logs follow:' >&2
    for log in "$RUN/backend.log" "$RUN/frontend.log" "$RUN/mongod.log"; do
      if [[ -f "$log" ]]; then
        echo "--- $(basename "$log") ---" >&2
        tail -n 80 "$log" >&2 || true
      fi
    done
  fi
  case "$RUN" in
    /tmp/punchlistings-http.*)
      rm -rf -- "$RUN"
      echo "CLEANUP: temporary run directory removed: $RUN" >&2
      ;;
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
# Exercise the lifecycle implementation and regression tests from this checkout,
# even when the current changes have not been committed yet.
cp -- "$ROOT/backend/server.py" "$CHECKOUT/backend/server.py"
cp -- "$ROOT/backend/tests/test_staging_runtime_safety.py" \
  "$CHECKOUT/backend/tests/test_staging_runtime_safety.py"
cp -- "$ROOT/pyproject.toml" "$CHECKOUT/pyproject.toml"
cp -- "$ROOT/uv.lock" "$CHECKOUT/uv.lock"
cp -- "$ROOT/backend/requirements.txt" "$CHECKOUT/backend/requirements.txt"
for tree in "$CHECKOUT" "$CHECKOUT/frontend" "$CHECKOUT/backend"; do
  for name in .env .env.local .env.production .env.production.local .env.development .env.development.local; do
    [[ ! -e "$tree/$name" ]] || {
      echo 'Runtime dotenv file found in isolated worktree; refusing HTTP run' >&2
      exit 1
    }
  done
done
ln -s "$ROOT/frontend/node_modules" "$CHECKOUT/frontend/node_modules"
mkdir "$RUN/db"
if [[ "$FAILURE_INJECTION" == landing-media ]]; then
  # Exercise the checked-out cleanup path even when the developer's changes
  # have not yet been committed into the archived source revision.
  cp -- "$ROOT/frontend/tests/landing-media.integration.mjs" \
    "$CHECKOUT/frontend/tests/landing-media.integration.mjs"
  echo 'Using current workspace landing-media failure check in isolated checkout'
fi

# All app/test processes get a fresh allowlisted environment. No Replit
# secrets, dotenv variables, provider credentials, or host proxy settings pass.
NODE_BIN=${PUNCHLISTINGS_NODE22_BIN:-}
if [[ "$FRONTEND_MODE" == production && "$FAILURE_INJECTION" != frontend-startup ]]; then
  if [[ -z "$NODE_BIN" ]]; then
    best=''
    for candidate in /nix/store/*nodejs-22*/bin/node; do
      [[ -x "$candidate" ]] || continue
      version=$("$candidate" --version 2>/dev/null || true)
      [[ "$version" =~ ^v22\. ]] || continue
      if [[ -z "$best" ]] || [[ "$(printf '%s\n%s\n' "$best" "$version" | sort -V | tail -n 1)" == "$version" ]]; then
        best=$version
        NODE_BIN=$candidate
      fi
    done
  fi
  [[ -x "$NODE_BIN" && "$("$NODE_BIN" --version)" =~ ^v22\. ]] || {
    echo 'Production-mode isolated HTTP acceptance requires an installed Node.js 22 binary' >&2
    exit 1
  }
fi
SAFE_PATH="$ROOT/.pythonlibs/bin:$PATH"
if [[ -n "$NODE_BIN" ]]; then SAFE_PATH="$(dirname "$NODE_BIN"):$SAFE_PATH"; fi
SAFE_ENV=(
  env -i
  "PATH=$SAFE_PATH"
  "HOME=$RUN"
  "TMPDIR=$MEDIA_TMPDIR"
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
  "GOOGLE_OAUTH_MODE=mock"
  "GOOGLE_OAUTH_MOCK_ENABLED=true"
  "GOOGLE_OAUTH_LIVE_APPROVED=false"
  "GOOGLE_PLACES_MODE=mock"
  "GOOGLE_PLACES_ENABLED=false"
  "GOOGLE_PLACES_LIVE_APPROVED=false"
  "GOOGLE_BUSINESS_MODE=mock"
  "GOOGLE_BUSINESS_ENABLED=true"
  "GOOGLE_BUSINESS_LIVE_APPROVED=false"
  "STRIPE_ENABLE_CASHAPP=0"
  "LANDING_MEDIA_STORAGE_MODE=isolated-local"
  "UV_CACHE_DIR=$ROOT/.cache/uv"
  "NEXT_TELEMETRY_DISABLED=1"
)

if [[ "$FRONTEND_MODE" == production && "$FAILURE_INJECTION" != frontend-startup ]]; then
  echo 'Building the isolated Next.js production server with the loopback FastAPI target'
  if ! (cd "$CHECKOUT/frontend" && "${SAFE_ENV[@]}" npm run build) >"$RUN/build.log" 2>&1; then
    tail -n 100 "$RUN/build.log" >&2 || true
    exit 1
  fi
  echo "Using isolated production frontend build $(cat "$CHECKOUT/frontend/.next/BUILD_ID")"
fi

# Check the explicit support range, lockfile, and dependency artifacts before
# starting disposable services. Extra interpreter directories are opt-in.
PYTHON_CHECK_DIRS=${PUNCHLISTINGS_LOCAL_HTTP_PYTHON_PATHS:-"$ROOT/.pythonlibs/bin"}
"${SAFE_ENV[@]}" "$ROOT/.pythonlibs/bin/python3" "$ROOT/scripts/offline_backend_preflight.py" \
  --root "$CHECKOUT" --python-paths "$PYTHON_CHECK_DIRS" --uv-bin "$(command -v uv)"

if [[ -n "$FAILURE_INJECTION" ]]; then
  SAFE_ENV+=("PUNCHLISTINGS_LOCAL_HTTP_FAILURE_INJECTION=$FAILURE_INJECTION")
fi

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

(cd "$CHECKOUT/frontend" && "${SAFE_ENV[@]}" node --input-type=module -e '
  import {MongoClient} from "mongodb";
  const uri = new URL(process.env.MONGO_URL);
  if (uri.hostname !== "127.0.0.1" || uri.port !== "42491" ||
      uri.pathname !== `/${process.env.DB_NAME}`) {
    throw Error("pre-initialization isolated Mongo identity mismatch");
  }
  const client = new MongoClient(process.env.MONGO_URL, {serverSelectionTimeoutMS: 1500});
  try {
    const db = client.db(process.env.DB_NAME);
    if (db.databaseName !== process.env.DB_NAME) throw Error("pre-initialization database name mismatch");
    await client.connect();
    await db.command({ping: 1});
    console.log(`PASS isolated Mongo identity before initialization: ${db.databaseName}`);
  } finally {
    await client.close().catch(() => {});
  }
')

(cd "$CHECKOUT/frontend" && "${SAFE_ENV[@]}" node --experimental-default-type=module scripts/initialize-isolated-demo.mjs)

(cd "$CHECKOUT/frontend" && "${SAFE_ENV[@]}" node --input-type=module -e '
  import {MongoClient} from "mongodb";
  const client = new MongoClient(process.env.MONGO_URL, {serverSelectionTimeoutMS: 1500});
  try {
    const uri = new URL(process.env.MONGO_URL);
    const db = client.db(process.env.DB_NAME);
    if (uri.hostname !== "127.0.0.1" || uri.port !== "42491" ||
        uri.pathname !== `/${process.env.DB_NAME}` || db.databaseName !== process.env.DB_NAME) {
      throw Error("isolated Mongo identity mismatch");
    }
    await client.connect();
    await db.command({ping: 1});
    if (await db.collection("users").countDocuments() < 1) {
      throw Error("synthetic demo identity fixtures missing");
    }
    console.log(`PASS isolated Mongo identity: 127.0.0.1:42491/${db.databaseName}`);
  } finally {
    await client.close().catch(() => {});
  }
')

(cd "$CHECKOUT/backend" && exec setsid "${SAFE_ENV[@]}" "$ROOT/.pythonlibs/bin/python3" \
  -m uvicorn server:app --host 127.0.0.1 --port 8002) >"$RUN/backend.log" 2>&1 &
BACKEND_PID=$!

backend_ready=false
for _ in $(seq 1 90); do
  if curl --noproxy '*' -fsS --max-time 3 http://127.0.0.1:8002/api/credits/packages >/dev/null 2>&1; then
    backend_ready=true
    break
  fi
  sleep 1
done
if [[ "$backend_ready" != true ]]; then
  echo 'Isolated backend readiness failed; bounded startup logs follow' >&2
  tail -n 80 "$RUN/backend.log" "$RUN/mongod.log" >&2 || true
  exit 1
fi

if [[ "$FAILURE_INJECTION" == frontend-startup ]]; then
  (
    cd "$CHECKOUT/frontend"
    exec setsid bash -c '
      for line in $(seq 1 120); do
        printf "STARTUP_LOG_LINE_%03d\n" "$line"
      done
      echo "CONTROLLED_FAILURE: frontend startup failed"
      sleep 2
      exit 73
    '
  ) >"$RUN/frontend.log" 2>&1 &
  FRONTEND_PID=$!
  echo 'STARTUP_FAILURE_INJECTED: frontend startup after isolated backend readiness'
  if wait "$FRONTEND_PID"; then
    echo 'Controlled frontend startup failure unexpectedly succeeded' >&2
    exit 1
  else
    frontend_status=$?
    echo "Isolated frontend startup failed with status $frontend_status" >&2
    exit 1
  fi
fi

if [[ "$FRONTEND_MODE" == production ]]; then
  (cd "$CHECKOUT/frontend" && exec setsid "${SAFE_ENV[@]}" npm run start -- -H 127.0.0.1 -p 5001) \
    >"$RUN/frontend.log" 2>&1 &
else
  (cd "$CHECKOUT/frontend" && exec setsid "${SAFE_ENV[@]}" npm run dev -- --webpack -H 127.0.0.1 -p 5001) \
    >"$RUN/frontend.log" 2>&1 &
fi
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
if grep -Eiq 'on_event.*deprecated|deprecated.*on_event' "$RUN/backend.log"; then
  echo 'Isolated FastAPI startup emitted a deprecated on_event lifecycle warning' >&2
  exit 1
fi

python3 - "$BACKEND_PID" "$DB_NAME" <<'PY'
import sys
from pathlib import Path

pid, expected_db = sys.argv[1:]
proc = Path(f"/proc/{pid}")
cmdline = proc.joinpath("cmdline").read_bytes().split(b"\0")
env = dict(
    item.split(b"=", 1)
    for item in proc.joinpath("environ").read_bytes().split(b"\0")
    if b"=" in item
)
required = {
    b"APP_ENV": b"isolated",
    b"CONFIRM_ISOLATED_STAGING": b"true",
    b"DB_NAME": expected_db.encode(),
    b"MONGO_URL": f"mongodb://127.0.0.1:42491/{expected_db}".encode(),
    b"APP_ORIGIN": b"http://127.0.0.1:5001",
    b"TWILIO_MODE": b"mock",
    b"SMS_LIVE_APPROVED": b"false",
    b"EMAIL_PROVIDER_ENABLED": b"false",
}
if any(env.get(key) != value for key, value in required.items()):
    raise SystemExit("Isolated FastAPI process identity or safe environment mismatch")
provider_keys = (
    b"RESEND_API_KEY", b"STRIPE_API_KEY", b"STRIPE_SECRET_KEY",
    b"STRIPE_WEBHOOK_SECRET", b"TWILIO_AUTH_TOKEN", b"TWILIO_ACCOUNT_SID",
    b"OPENAI_API_KEY", b"GROQ_API_KEY", b"GOOGLE_AI_API_KEY",
    b"GOOGLE_PLACES_API_KEY", b"GOOGLE_OAUTH_CLIENT_ID",
    b"GOOGLE_OAUTH_CLIENT_SECRET", b"GOOGLE_BUSINESS_CLIENT_ID",
    b"GOOGLE_BUSINESS_CLIENT_SECRET", b"GOOGLE_BUSINESS_TOKEN_ENCRYPTION_KEY",
    b"EMERGENT_LLM_KEY", b"VAPID_PRIVATE_KEY",
)
if any(env.get(key) for key in provider_keys):
    raise SystemExit("Provider credential unexpectedly inherited by isolated FastAPI")
if not any(b"uvicorn" in item for item in cmdline) or b"--port" not in cmdline or b"8002" not in cmdline:
    raise SystemExit("FastAPI process identity check failed")
print("PASS isolated FastAPI process identity and provider-disabled environment")
PY

if ! (cd "$CHECKOUT/frontend" && "${SAFE_ENV[@]}" node --input-type=module -e '
  import {MongoClient} from "mongodb";
  const uri = new URL(process.env.MONGO_URL);
  if (uri.hostname !== "127.0.0.1" || uri.port !== "42491" ||
      uri.pathname !== `/${process.env.DB_NAME}`) {
    throw Error("post-start isolated Mongo identity mismatch");
  }
  const client = new MongoClient(process.env.MONGO_URL, {serverSelectionTimeoutMS: 1500});
  try {
    const db = client.db(process.env.DB_NAME);
    if (db.databaseName !== process.env.DB_NAME) throw Error("post-start database name mismatch");
    await client.connect();
    await db.command({ping: 1});
    const deadline = Date.now() + 30_000;
    let appliedMigrations = 0;
    while (Date.now() < deadline) {
      const users = await db.collection("users").countDocuments();
      appliedMigrations = await db.collection("migrations").countDocuments();
      if (users > 0 && appliedMigrations > 0) break;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    if (appliedMigrations < 1) throw Error("isolated runtime migration did not complete");
    console.log(`PASS isolated Mongo and migration identity after startup: ${db.databaseName}; migrations=${appliedMigrations}`);
  } finally {
    await client.close().catch(() => {});
  }
'); then
  echo 'Isolated runtime migration check failed; bounded startup logs follow' >&2
  tail -n 80 "$RUN/backend.log" "$RUN/frontend.log" >&2 || true
  exit 1
fi

if [[ "$PAUSE_AFTER_READY" == true ]]; then
  echo "INTERRUPT_TEST_READY: $RUN"
  while [[ ! -e "$RUN/continue" ]]; do
    sleep 0.1
  done
fi

curl --noproxy '*' -fsS --max-time 5 http://127.0.0.1:8002/openapi.json >/dev/null
python3 "$CHECKOUT/scripts/backend-readiness-probe.py" \
  --url http://127.0.0.1:8002/openapi.json --timeout 1
curl --noproxy '*' -fsS --max-time 5 http://127.0.0.1:8002/api/credits/packages >"$RUN/backend-packages.json"
curl --noproxy '*' -fsS --max-time 5 http://127.0.0.1:5001/api/credits/packages >"$RUN/proxied-packages.json"
cmp -s "$RUN/backend-packages.json" "$RUN/proxied-packages.json" || {
  echo 'Isolated Next.js to FastAPI proxy response did not match backend response' >&2
  exit 1
}
echo 'PASS isolated FastAPI OpenAPI/readiness and Next.js-to-FastAPI proxy checks'

page_status=$(curl --noproxy '*' -sS -D "$RUN/page.headers" -o /dev/null \
  --max-time 30 -w '%{http_code}' http://127.0.0.1:5001/)
[[ "$page_status" == 200 ]] || {
  echo "Isolated page request returned HTTP $page_status" >&2
  exit 1
}
grep -Eiq "^Content-Security-Policy:.*script-src[^;]*nonce-" "$RUN/page.headers" || {
  echo 'Isolated page response lost its nonce-based CSP' >&2
  exit 1
}
grep -Eiq '^X-Content-Type-Options:[[:space:]]*nosniff' "$RUN/page.headers" || {
  echo 'Isolated page response lost X-Content-Type-Options' >&2
  exit 1
}
grep -Eiq '^Referrer-Policy:[[:space:]]*strict-origin-when-cross-origin' "$RUN/page.headers" || {
  echo 'Isolated page response lost Referrer-Policy' >&2
  exit 1
}
grep -Fqi 'Permissions-Policy: camera=(), microphone=(), geolocation=(self)' "$RUN/page.headers" || {
  echo 'Isolated page response lost Permissions-Policy' >&2
  exit 1
}
grep -Eiq '^X-Frame-Options:[[:space:]]*ALLOWALL' "$RUN/page.headers" || {
  echo 'Isolated page response lost X-Frame-Options' >&2
  exit 1
}

# Use a Next-owned API route; external FastAPI rewrites retain backend response headers.
api_status=$(curl --noproxy '*' -sS -D "$RUN/api.headers" -o /dev/null \
  --max-time 10 -w '%{http_code}' http://127.0.0.1:5001/api/legal)
[[ "$api_status" == 200 ]] || {
  echo "Isolated API request returned HTTP $api_status" >&2
  exit 1
}
if grep -Eiq '^Content-Security-Policy:' "$RUN/api.headers"; then
  echo 'API response unexpectedly received page-only Content-Security-Policy' >&2
  exit 1
fi
grep -Eiq '^X-Content-Type-Options:[[:space:]]*nosniff' "$RUN/api.headers" || {
  echo 'Isolated API response lost X-Content-Type-Options' >&2
  exit 1
}
grep -Eiq '^Referrer-Policy:[[:space:]]*strict-origin-when-cross-origin' "$RUN/api.headers" || {
  echo 'Isolated API response lost Referrer-Policy' >&2
  exit 1
}
grep -Fqi 'Access-Control-Allow-Origin: *' "$RUN/api.headers" || {
  echo 'Isolated API response lost its configured CORS header' >&2
  exit 1
}
echo 'PASS isolated proxy page security headers and API header exclusions'

run_pytest() {
  local label=$1
  shift
  echo "Running $label"
  set +e
  (cd "$CHECKOUT" && exec setsid "${SAFE_ENV[@]}" uv run --offline --no-project \
    --with-requirements "$CHECKOUT/backend/requirements.txt" -- python -m pytest -q \
    "$@") >"$RUN/pytest.log" 2>&1 &
  PYTEST_PID=$!
  wait "$PYTEST_PID"
  TEST_STATUS=$?
  set -e
  tail -n 100 "$RUN/pytest.log"
  if grep -Eiq 'on_event.*deprecated|deprecated.*on_event' "$RUN/pytest.log"; then
    echo 'Isolated backend tests emitted a deprecated on_event lifecycle warning' >&2
    exit 1
  fi
  if [[ "$TEST_STATUS" -ne 0 ]]; then
    echo "Isolated $label exit status: $TEST_STATUS" >&2
    tail -n 80 "$RUN/backend.log" "$RUN/frontend.log" >&2 || true
    exit "$TEST_STATUS"
  fi
  PYTEST_PID=''
  echo "PASS: $label"
}

if [[ "$TEST_SCOPE" == share-invoice-render ]]; then
  run_pytest 'targeted isolated invoice share-page test' \
    backend/tests/test_session11_send_docs.py::TestSharePages::test_share_invoice_renders
elif [[ "$TEST_SCOPE" == all ]]; then
  NON_HTTP_TARGETS=()
  for path in "$CHECKOUT"/backend/tests/test_*.py; do
    case "$(basename "$path")" in
      test_auto_match_photos.py|test_session9_features.py|test_session10_features.py|test_session11_send_docs.py)
        continue
        ;;
    esac
    NON_HTTP_TARGETS+=("backend/tests/$(basename "$path")")
  done
  run_pytest 'all non-HTTP backend suites on disposable MongoDB' "${NON_HTTP_TARGETS[@]}"
  run_pytest 'the four isolated HTTP suites on loopback port 5001' \
    backend/tests/test_auto_match_photos.py \
    backend/tests/test_session9_features.py \
    backend/tests/test_session10_features.py \
    backend/tests/test_session11_send_docs.py
fi

if [[ "$TEST_SCOPE" == all || "$TEST_SCOPE" == media-lifecycle ]]; then
  echo 'Running authenticated landing-media acceptance with isolated local storage'
  (cd "$CHECKOUT/frontend" && "${SAFE_ENV[@]}" node tests/landing-media.integration.mjs)
fi
if [[ "$TEST_SCOPE" == all ]]; then
  echo 'Running synthetic wallet variance review against the disposable database'
  (cd "$CHECKOUT/frontend" && "${SAFE_ENV[@]}" node tests/wallet-variance-isolated.mjs)
fi
echo 'PASS: authorized isolated checks completed; cleanup follows.'

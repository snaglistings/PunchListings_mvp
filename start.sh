#!/bin/bash
set -euo pipefail
ROOT=$(cd "$(dirname "$0")" && pwd)
source "$ROOT/scripts/staging-groq-environment.sh"
punchlistings_select_staging_groq
if [[ "${APP_ENV:-}" == production && "${PUNCHLISTINGS_START_MODE:-}" != production ]]; then
  echo 'Production APP_ENV requires PUNCHLISTINGS_START_MODE=production' >&2
  exit 1
fi
# Explicit disposable CI mode: use preinstalled dependencies and loopback listeners.
BIND_HOST=0.0.0.0
if [[ "${PUNCHLISTINGS_ISOLATED_SUPERVISOR:-}" == true ]]; then
  [[ "${GITHUB_ACTIONS:-}" == true && "${CONFIRM_ISOLATED_STAGING:-}" == true && "${PUNCHLISTINGS_START_MODE:-}" == production && "${DB_NAME:-}" =~ ^policy_staging_rollback_[0-9]+_[0-9]+$ && "${MONGO_URL:-}" == "mongodb://127.0.0.1:42491/$DB_NAME" && "${APP_ORIGIN:-}" == http://127.0.0.1:5000 && "${TWILIO_MODE:-}" == mock && "${SMS_LIVE_APPROVED:-}" == false && "${LANDING_MEDIA_STORAGE_MODE:-}" == isolated-local ]] || { echo 'Unsafe isolated supervisor configuration' >&2; exit 1; }
  for dir in "$ROOT" "$ROOT/frontend" "$ROOT/backend"; do
    for name in .env .env.local .env.production .env.production.local .env.development .env.development.local; do
      [[ ! -e "$dir/$name" ]] || { echo 'Runtime dotenv refused' >&2; exit 1; }
    done
  done
  [[ -d "$ROOT/frontend/.next" && -d "$ROOT/frontend/node_modules/next" ]]
  BIND_HOST=127.0.0.1
fi
# Lock is held by the supervisor, not its children.
exec 9>"$ROOT/.git/punchlistings-start.lock"
if ! flock -n 9; then
  echo "An existing PunchListings launcher holds the lock; requesting a clean handover..."
  # Never treat an unrelated listener as our app, or exit successfully while a
  # different shell owns the services: the workflow must supervise its own run.
  python3 - "$ROOT" <<'PY'
import os, signal, sys
from pathlib import Path

root = Path(sys.argv[1]).resolve()
try:
    pid_text, expected_start = (root / '.git/punchlistings-start.pid').read_text().split()
    pid = int(pid_text)
    if pid <= 1 or pid == os.getppid():
        raise ValueError('invalid launcher PID')
    proc = Path(f'/proc/{pid}')
    start = (proc / 'stat').read_text().rsplit(')', 1)[1].split()[19]
    args = [os.fsdecode(arg) for arg in (proc / 'cmdline').read_bytes().split(b'\0') if arg]
    # The launcher changes cwd to frontend after starting, so a relative script
    # argument must not be resolved against its current working directory.
    # The PID start time and exact fd9 inode below tie it to this workspace.
    is_launcher = (
        len(args) == 2 and Path(args[0]).name == 'bash'
        and args[1] in ('start.sh', './start.sh', str(root / 'start.sh'))
    )
    lock = (root / '.git/punchlistings-start.lock').stat()
    held = (proc / 'fd/9').stat()
    if (start != expected_start or not is_launcher
            or (held.st_dev, held.st_ino) != (lock.st_dev, lock.st_ino)):
        raise ValueError('launcher identity or lock ownership did not match')
    # A pidfd prevents a PID-reuse race between identity checking and signalling.
    fd = os.pidfd_open(pid)
    try:
        current_start = (proc / 'stat').read_text().rsplit(')', 1)[1].split()[19]
        if current_start != expected_start:
            raise ValueError('launcher identity changed')
        signal.pidfd_send_signal(fd, signal.SIGTERM)
        print('Requested shutdown of the verified previous launcher', flush=True)
    finally:
        os.close(fd)
except (FileNotFoundError, ProcessLookupError):
    print('Previous launcher already exited; waiting for the lock', flush=True)
except (OSError, ValueError) as exc:
    sys.exit(f'Refusing to stop an unverified process: {exc}')
PY
  if ! flock -w 60 9; then
    echo "✗ Previous launcher did not release the startup lock within 60 seconds"
    exit 1
  fi
  echo "✓ Startup lock acquired; this workflow now owns the application"
fi
python3 - <<'PY'
import socket, sys
for port in (5000, 8001):
    with socket.socket() as s:
        s.settimeout(1)
        if s.connect_ex(('127.0.0.1', port)) == 0:
            sys.exit(f'Port {port} already occupied; stop the existing instance first.')
PY
BACKEND_PID=''
FRONTEND_PID=''
# Recovery budget is per service per launcher lifetime; no infinite restart loops.
MAX_SERVICE_RESTARTS=3
BACKEND_PROBE_INTERVAL_SECONDS=5
BACKEND_STARTUP_GRACE_SECONDS=60
BACKEND_FAILURE_LIMIT=3
BACKEND_START_EPOCH=0
BACKEND_LAST_PROBE_EPOCH=0
BACKEND_READY_ONCE=false
BACKEND_FAILED_PROBES=0
SUPERVISOR_LOG="$ROOT/.git/punchlistings-supervisor.log"
service_event() {
  local line
  line="$(date -u +%Y-%m-%dT%H:%M:%SZ) [supervisor] $*"
  printf '%s\n' "$line"
  python3 "$ROOT/scripts/supervisor-log.py" "$SUPERVISOR_LOG" "$line" 9>&- || echo '[supervisor] diagnostic persistence failed' >&2
}
memory_snapshot() {
  local details
  details=$(python3 - <<'PY'
import json
from pathlib import Path
out={}
try:
    root=Path('/sys/fs/cgroup').resolve()
    rel=next((s.split(':',2)[2] for s in Path('/proc/self/cgroup').read_text().splitlines() if s.startswith('0::')), '/')
    group=(root/rel.lstrip('/')).resolve()
    if group!=root and root not in group.parents: raise ValueError('outside cgroup')
    for name in ('memory.current','memory.peak','memory.max'):
        try:
            v=(group/name).read_text().strip()
            if v.isdigit() or v=='max': out[name]=int(v) if v.isdigit() else v
        except OSError: pass
    try:
        for line in (group/'memory.events').read_text().splitlines():
            key,value=line.split()
            if key in ('low','high','max','oom','oom_kill','oom_group_kill') and value.isdigit():out['events.'+key]=int(value)
    except (OSError,ValueError): pass
except (OSError,ValueError): pass
print(json.dumps(out,sort_keys=True,separators=(',',':')))
PY
  ) || details='{}'
  service_event "memory diagnostics phase=$1 service=$2 cgroup_aggregate=$details"
}
DATABASE_WATCH_PID=''
BACKOFF_PID=''
PID_FILE="$ROOT/.git/punchlistings-start.pid"
cleanup() {
  trap - EXIT INT TERM
  if [ -n "$BACKOFF_PID" ]; then kill "$BACKOFF_PID" 2>/dev/null || true; wait "$BACKOFF_PID" 2>/dev/null || true; fi
  for pid in "$FRONTEND_PID" "$BACKEND_PID" "$DATABASE_WATCH_PID"; do
    if [ -n "$pid" ]; then kill -TERM -- "-$pid" 2>/dev/null || true; fi
  done
  for pid in "$FRONTEND_PID" "$BACKEND_PID" "$DATABASE_WATCH_PID"; do
    if [ -n "$pid" ]; then wait "$pid" 2>/dev/null || true; fi
  done
  rm -f -- "$PID_FILE"
}
trap cleanup EXIT
trap 'service_event "intentional shutdown signal=INT"; exit 130' INT
trap 'service_event "intentional shutdown signal=TERM"; exit 143' TERM
# Record Linux process identity, not just PID, to protect against PID reuse.
python3 - "$PID_FILE" <<'PY'
import os, sys
pid, path = str(os.getppid()), sys.argv[1]
start = open(f'/proc/{pid}/stat').read().rsplit(')', 1)[1].split()[19]
tmp = path + '.tmp'
with open(tmp, 'w') as f:
    f.write(f'{pid} {start}\n')
os.replace(tmp, path)
PY
command -v setsid >/dev/null || { echo 'setsid is required for process cleanup'; exit 1; }

echo "=== Starting Punchlistings ==="

# ── MongoDB ──────────────────────────────────────────────────────────────────
source "$ROOT/scripts/local-mongo.sh"
MONGO_TARGET=$(cd "$ROOT/frontend" && node --env-file-if-exists=.env --env-file-if-exists=.env.local -e 'try {const u=new URL(process.env.MONGO_URL||"");console.log(u.protocol==="mongodb:"&&["127.0.0.1","localhost"].includes(u.hostname)&&(!u.port||u.port==="27017")?"local":"external")}catch{console.log("unknown")}')
if [ "$MONGO_TARGET" != local ]; then
  echo "Using configured external database; no local recovery monitor will run"
elif ! mongod --version &>/dev/null; then
  echo "⚠  mongod not found — skipping local MongoDB startup"
  echo "   Set MONGO_URL to a MongoDB Atlas connection string to use an external DB"
else
  ensure_local_mongo 9>&-
  echo "✓ MongoDB accepting connections; enabling runtime recovery"
  setsid bash -c 'set -euo pipefail; source "$1"; watch_local_mongo' \
    bash "$ROOT/scripts/local-mongo.sh" 9>&- &
  DATABASE_WATCH_PID=$!
fi

# ── Python backend ────────────────────────────────────────────────────────────
cd "$ROOT/backend"
if [[ "${PUNCHLISTINGS_ISOLATED_SUPERVISOR:-}" != true ]] && ! python3 -c "import fastapi, uvicorn, motor, pymongo, jwt, httpx, apscheduler, openai, stripe, dotenv" 2>/dev/null; then
  echo "Installing Python dependencies..."
  pip install -r requirements.txt --quiet 2>&1 | tail -3
fi

start_backend() {
  local -a args=(server:app --host "$BIND_HOST" --port 8001)
  if [ "${PUNCHLISTINGS_START_MODE:-development}" != production ]; then args+=(--reload); fi
  (cd "$ROOT/backend"; exec setsid uvicorn "${args[@]}") 9>&- &
  BACKEND_PID=$!
  BACKEND_START_EPOCH=$(date +%s)
  BACKEND_LAST_PROBE_EPOCH=0
  BACKEND_READY_ONCE=false
  BACKEND_FAILED_PROBES=0
  service_event "FastAPI started pid=$BACKEND_PID"
}

# ── Next.js frontend ──────────────────────────────────────────────────────────
cd "$ROOT/frontend"

# Install node_modules if missing or incomplete
if [ ! -f "node_modules/.package-lock.json" ] && [ ! -d "node_modules/next" ]; then
  echo "Installing Node.js dependencies..."
  npm ci --legacy-peer-deps --no-audit --no-fund 2>&1 | tail -5
fi

start_frontend() {
  local mode=dev
  if [ "${PUNCHLISTINGS_START_MODE:-development}" = production ]; then mode=start; fi
  (cd "$ROOT/frontend"; exec setsid npm run "$mode" -- -H "$BIND_HOST" -p 5000) 9>&- &
  FRONTEND_PID=$!
  service_event "Next.js started pid=$FRONTEND_PID mode=$mode"
}

# Wait for an exited service's process group to drain before restarting.
# A surviving worker must not compete for the old listener.
drain_group() {
  local pid=$1
  kill -TERM -- "-$pid" 2>/dev/null || true
  for ((i=0;i<20;i++)); do
    if ! kill -0 -- "-$pid" 2>/dev/null; then return 0; fi
    sleep .25
  done
  # Do not start another listener if old workers are still present.
  return 1
}

revision=$(git -C "$ROOT" rev-parse --short=12 HEAD 2>/dev/null || echo unknown)
service_event "launcher revision=$revision mode=${PUNCHLISTINGS_START_MODE:-development}"
memory_snapshot baseline supervisor
start_backend
start_frontend
backend_restarts=0
frontend_restarts=0
while :; do
  SERVICE_PIDS=("$BACKEND_PID" "$FRONTEND_PID")
  if [ -n "$DATABASE_WATCH_PID" ]; then SERVICE_PIDS+=("$DATABASE_WATCH_PID"); fi
  EXITED_PID=''
  EXIT_STATUS=0
  EXIT_REASON=process-exit
  # Bash wait -n can miss children that exited before this call (e.g. during
  # another service's backoff). Check the shell's own running-job table first,
  # then collect the exact child's saved exit status with wait PID.
  while [ -z "$EXITED_PID" ]; do
    running=$(jobs -pr)
    for pid in "${SERVICE_PIDS[@]}"; do
      if ! grep -Fxq "$pid" <<< "$running"; then EXITED_PID=$pid; break; fi
    done
    if [ -z "$EXITED_PID" ]; then
      now=$(date +%s)
      if (( now - BACKEND_LAST_PROBE_EPOCH >= BACKEND_PROBE_INTERVAL_SECONDS )); then
        BACKEND_LAST_PROBE_EPOCH=$now
        if python3 "$ROOT/scripts/backend-readiness-probe.py" --timeout 1; then
          BACKEND_READY_ONCE=true
          BACKEND_FAILED_PROBES=0
        else
          BACKEND_FAILED_PROBES=$((BACKEND_FAILED_PROBES+1))
          if { [ "$BACKEND_READY_ONCE" = true ] && (( BACKEND_FAILED_PROBES >= BACKEND_FAILURE_LIMIT )); } \
            || { [ "$BACKEND_READY_ONCE" = false ] && (( now - BACKEND_START_EPOCH >= BACKEND_STARTUP_GRACE_SECONDS )); }; then
            EXITED_PID=$BACKEND_PID
            EXIT_STATUS=1
            EXIT_REASON=backend-readiness
            service_event "FastAPI readiness probe failed; restarting its process group"
          fi
        fi
      fi
    fi
    if [ -z "$EXITED_PID" ]; then
      sleep .2 9>&- &
      BACKOFF_PID=$!
      wait "$BACKOFF_PID"
      BACKOFF_PID=''
    fi
  done
  if [ "$EXIT_REASON" = backend-readiness ]; then
    EXITED_SERVICE=FastAPI
    count=$backend_restarts
  else
    wait "$EXITED_PID" || EXIT_STATUS=$?
    case "${EXITED_PID:-}" in
      "$BACKEND_PID") EXITED_SERVICE=FastAPI; count=$backend_restarts ;;
      "$FRONTEND_PID") EXITED_SERVICE=Next.js; count=$frontend_restarts ;;
      "$DATABASE_WATCH_PID") service_event "MongoDB recovery monitor exited status=$EXIT_STATUS; recovery exhausted"; exit 1 ;;
      *) service_event "wait failed status=$EXIT_STATUS"; exit 1 ;;
    esac
  fi
  service_event "$EXITED_SERVICE exited with status $EXIT_STATUS"
  memory_snapshot exit "$EXITED_SERVICE"
  if [ "$EXIT_STATUS" -eq 0 ]; then EXIT_STATUS=1; fi
  if ! drain_group "$EXITED_PID"; then
    service_event "$EXITED_SERVICE old process group remains; refusing duplicate start"
    exit "$EXIT_STATUS"
  fi
  if [ "$EXIT_REASON" = backend-readiness ]; then wait "$EXITED_PID" 2>/dev/null || true; fi
  if [ "$count" -ge "$MAX_SERVICE_RESTARTS" ]; then
    service_event "$EXITED_SERVICE restart budget exhausted; stopping remaining services"
    exit "$EXIT_STATUS"
  fi
  count=$((count+1))
  delay=$((2**(count-1)))
  service_event "$EXITED_SERVICE restart attempt=$count/$MAX_SERVICE_RESTARTS delay=${delay}s"
  # Background sleep + wait permits TERM/INT traps during backoff.
  sleep "$delay" 9>&- &
  BACKOFF_PID=$!
  wait "$BACKOFF_PID"
  BACKOFF_PID=''
  if [ "$EXITED_SERVICE" = FastAPI ]; then
    backend_restarts=$count
    start_backend
  else
    frontend_restarts=$count
    start_frontend
  fi
done

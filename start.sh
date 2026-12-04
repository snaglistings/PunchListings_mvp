#!/bin/bash
set -euo pipefail
ROOT=$(cd "$(dirname "$0")" && pwd)
# Lock is held by the supervisor, not its children.
exec 9>"$ROOT/.git/punchlistings-start.lock"
flock -n 9 || { echo 'PunchListings startup already running'; exit 1; }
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
MONGO_WATCH_PID=''
PID_FILE="$ROOT/.git/punchlistings-start.pid"
cleanup() {
  trap - EXIT INT TERM
  for pid in "$FRONTEND_PID" "$BACKEND_PID" "$MONGO_WATCH_PID"; do
    if [ -n "$pid" ]; then kill -TERM -- "-$pid" 2>/dev/null || true; fi
  done
  for pid in "$FRONTEND_PID" "$BACKEND_PID" "$MONGO_WATCH_PID"; do
    if [ -n "$pid" ]; then wait "$pid" 2>/dev/null || true; fi
  done
  rm -f -- "$PID_FILE"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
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
mkdir -p /tmp/mongodb/data
if ! mongod --version &>/dev/null; then
  echo "⚠  mongod not found — skipping local MongoDB startup"
  echo "   Set MONGO_URL to a MongoDB Atlas connection string to use an external DB"
else
  mkdir -p /tmp/mongodb/data
  # Use pgrep to check if a mongod process is actually running.
  # mongod does not support --eval or --serverSelectionTimeoutMS; those are
  # client (mongosh) flags and would be silently ignored or cause errors.
  if pgrep -x mongod &>/dev/null; then
    echo "✓ MongoDB already running (PID $(pgrep -x mongod))"
  else
    # mongod is NOT running — safe to clean up stale lock files from prior crash
    # MongoDB handles recovery; never remove database lock files.
    echo "Starting MongoDB..."
    mongod \
      --dbpath /tmp/mongodb/data \
      --bind_ip 127.0.0.1 \
      --port 27017 \
      --fork \
      --logpath /tmp/mongodb/mongod.log \
      --quiet 9>&-
    # Wait up to 10 seconds for the forked process to appear
    for i in $(seq 1 10); do
      if pgrep -x mongod &>/dev/null; then
        break
      fi
      sleep 1
    done
    echo "✓ MongoDB started (PID $(pgrep -x mongod))"
  fi
fi

# ── Python backend ────────────────────────────────────────────────────────────
echo "Installing Python dependencies..."
cd "$ROOT/backend"
pip install -r requirements.txt --quiet 2>&1 | tail -3

echo "Starting FastAPI backend on port 8001..."
setsid uvicorn server:app --host 0.0.0.0 --port 8001 --reload 9>&- &
BACKEND_PID=$!
echo "✓ FastAPI started (PID $BACKEND_PID)"

# ── Next.js frontend ──────────────────────────────────────────────────────────
cd "$ROOT/frontend"

# Install node_modules if missing or incomplete
if [ ! -f "node_modules/.package-lock.json" ] && [ ! -d "node_modules/next" ]; then
  echo "Installing Node.js dependencies..."
  npm install --legacy-peer-deps 2>&1 | tail -5
fi

echo "Starting Next.js on port 5000 (Webpack)..."
setsid npm run dev -- -p 5000 9>&- &
FRONTEND_PID=$!
# Watch only the configured local development database, never Atlas.
MONGO_TARGET=$(cd "$ROOT/frontend" && node --env-file-if-exists=.env --env-file-if-exists=.env.local -e 'try {const u=new URL(process.env.MONGO_URL||"");console.log(u.protocol==="mongodb:"&&["127.0.0.1","localhost"].includes(u.hostname)&&(!u.port||u.port==="27017")?"local":"external")}catch{console.log("unknown")}')
if [ "$MONGO_TARGET" = local ]; then
  setsid bash "$ROOT/scripts/mongo-watchdog.sh" watch 9>&- &
  MONGO_WATCH_PID=$!
fi
wait -n "$BACKEND_PID" "$FRONTEND_PID"

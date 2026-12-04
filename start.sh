#!/bin/bash
set -euo pipefail
ROOT=$(cd "$(dirname "$0")" && pwd)
# Lock is held by the supervisor, not its children.
exec 9>"$ROOT/.git/punchlistings-start.lock"
services_ready() {
  python3 - <<'PY'
import socket, sys
for port in (5000, 8001):
    try:
        with socket.create_connection(('127.0.0.1', port), timeout=0.5):
            pass
    except OSError:
        sys.exit(1)
sys.exit(0)
PY
}
if ! flock -n 9; then
  echo "PunchListings startup already running; checking the active services..."
  for _ in $(seq 1 90); do
    if services_ready; then
      echo "✓ Existing PunchListings instance is healthy; leaving it running"
      exit 0
    fi
    sleep 1
  done
  echo "✗ Another startup still holds the lock, but the app services did not become ready"
  exit 1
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
PID_FILE="$ROOT/.git/punchlistings-start.pid"
cleanup() {
  trap - EXIT INT TERM
  for pid in "$FRONTEND_PID" "$BACKEND_PID"; do
    if [ -n "$pid" ]; then kill -TERM -- "-$pid" 2>/dev/null || true; fi
  done
  for pid in "$FRONTEND_PID" "$BACKEND_PID"; do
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
mongo_ready() {
  python3 - <<'PY'
import socket, sys
with socket.socket() as s:
    s.settimeout(0.5)
    sys.exit(0 if s.connect_ex(('127.0.0.1', 27017)) == 0 else 1)
PY
}
if ! mongod --version &>/dev/null; then
  echo "⚠  mongod not found — skipping local MongoDB startup"
  echo "   Set MONGO_URL to a MongoDB Atlas connection string to use an external DB"
else
  # A mongod process can still exist briefly while shutting down. Confirm that
  # it accepts connections before treating it as ready for the application.
  if pgrep -x mongod &>/dev/null && ! mongo_ready; then
    echo "MongoDB process exists but is not accepting connections; waiting for shutdown..."
    for _ in $(seq 1 15); do
      mongo_ready && break
      pgrep -x mongod &>/dev/null || break
      sleep 1
    done
  fi

  if mongo_ready; then
    echo "✓ MongoDB already accepting connections"
  elif pgrep -x mongod &>/dev/null; then
    echo "✗ MongoDB process is still running but not accepting connections; refusing to start the app without its database."
    exit 1
  else
    echo "Starting MongoDB..."
    mongod \
      --dbpath /tmp/mongodb/data \
      --bind_ip 127.0.0.1 \
      --port 27017 \
      --fork \
      --logpath /tmp/mongodb/mongod.log \
      --quiet 9>&-
    # Wait for the database socket, not just the daemon process, to be ready.
    for _ in $(seq 1 15); do
      if mongo_ready; then break; fi
      sleep 1
    done
    if ! mongo_ready; then
      echo "✗ MongoDB did not accept connections after startup; see /tmp/mongodb/mongod.log"
      exit 1
    fi
    echo "✓ MongoDB started and accepting connections (PID $(pgrep -x mongod))"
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
wait -n "$BACKEND_PID" "$FRONTEND_PID"

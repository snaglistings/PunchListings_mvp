#!/bin/bash
set -euo pipefail
ROOT=$(cd "$(dirname "$0")" && pwd)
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

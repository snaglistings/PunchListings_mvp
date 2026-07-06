#!/bin/bash
set -e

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
    rm -f /tmp/mongodb/data/mongod.lock /tmp/mongodb/data/WiredTiger.lock
    echo "Starting MongoDB..."
    mongod \
      --dbpath /tmp/mongodb/data \
      --bind_ip 127.0.0.1 \
      --port 27017 \
      --fork \
      --logpath /tmp/mongodb/mongod.log \
      --quiet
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
cd /home/runner/workspace/backend
pip install -r requirements.txt --quiet 2>&1 | tail -3

echo "Starting FastAPI backend on port 8001..."
uvicorn server:app --host 0.0.0.0 --port 8001 --reload &
FASTAPI_PID=$!
echo "✓ FastAPI started (PID $FASTAPI_PID)"

# ── Next.js frontend ──────────────────────────────────────────────────────────
cd /home/runner/workspace/frontend

# Install node_modules if missing or incomplete
if [ ! -f "node_modules/.package-lock.json" ] && [ ! -d "node_modules/next" ]; then
  echo "Installing Node.js dependencies..."
  npm install --legacy-peer-deps 2>&1 | tail -5
fi

echo "Starting Next.js on port 5000 (Turbopack)..."
exec npm run dev -- -p 5000 --turbopack

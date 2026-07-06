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
  # Check if mongod is actually responding; if not, (re)start it
  if mongod --version &>/dev/null && ! mongod --dbpath /tmp/mongodb/data --bind_ip 127.0.0.1 --port 27017 --serverSelectionTimeoutMS 1000 --eval "db.adminCommand('ping')" &>/dev/null 2>&1; then
    # Remove stale lock files that prevent restart after crash
    rm -f /tmp/mongodb/data/mongod.lock /tmp/mongodb/data/WiredTiger.lock
    echo "Starting MongoDB..."
    mongod \
      --dbpath /tmp/mongodb/data \
      --bind_ip 127.0.0.1 \
      --port 27017 \
      --fork \
      --logpath /tmp/mongodb/mongod.log \
      --quiet
    # Wait up to 10 seconds for MongoDB to be ready
    for i in $(seq 1 10); do
      if mongod --dbpath /tmp/mongodb/data --bind_ip 127.0.0.1 --port 27017 --serverSelectionTimeoutMS 500 --eval "db.adminCommand('ping')" &>/dev/null 2>&1; then
        break
      fi
      sleep 1
    done
    echo "✓ MongoDB started"
  else
    echo "✓ MongoDB already running"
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

echo "Starting Next.js on port 5000..."
exec npm run dev -- -p 5000

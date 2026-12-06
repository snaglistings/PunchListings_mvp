#!/bin/bash
set -e

echo "=== Starting Punchlistings ==="

# Local defaults only in development. Production deployment is not authorized.
export APP_ENV="${APP_ENV:-development}"
if [[ "$APP_ENV" == "development" ]]; then
  export NODE_ENV="${NODE_ENV:-development}"
  export MONGO_URL="${MONGO_URL:-mongodb://127.0.0.1:27017}"
  export DB_NAME="${DB_NAME:-punchlistings}"
else
  : "${MONGO_URL:?Explicit MongoDB URI required}"
  : "${DB_NAME:?Explicit database name required}"
fi
if [[ "$APP_ENV" == "production" ]]; then echo "Production launcher requires separate qualification"; exit 1; fi
ROOT="$(cd "$(dirname "$0")" && pwd)"
(cd "$ROOT/backend" && python -c 'from database_config import database_config; database_config()')
if [[ "$APP_ENV" == "development" ]]; then
  mkdir -p /tmp/mongodb/data
  if ! pgrep -x mongod >/dev/null; then
    command -v mongod >/dev/null
    mongod --dbpath /tmp/mongodb/data --bind_ip 127.0.0.1 --port 27017 --fork --logpath /tmp/mongodb/mongod.log --quiet
  fi
else
  echo "Using explicit isolated database; no local MongoDB startup"
fi

# ── Python backend ────────────────────────────────────────────────────────────
echo "Installing Python dependencies..."
cd "$ROOT/backend"
pip install -r requirements.txt --quiet 2>&1 | tail -3

echo "Starting FastAPI backend on port 8001..."
uvicorn server:app --host 0.0.0.0 --port 8001 --reload &
FASTAPI_PID=$!
echo "✓ FastAPI started (PID $FASTAPI_PID)"

# ── Next.js frontend ──────────────────────────────────────────────────────────
cd "$ROOT/frontend"

# Install node_modules if missing or incomplete
if [ ! -f "node_modules/.package-lock.json" ] && [ ! -d "node_modules/next" ]; then
  echo "Installing Node.js dependencies..."
  npm install --legacy-peer-deps 2>&1 | tail -5
fi

echo "Starting Next.js on port 5000 (Turbopack)..."
exec npm run dev -- -p 5000 --turbopack

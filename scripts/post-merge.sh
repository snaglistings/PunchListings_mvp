#!/bin/bash
# Post-merge setup — runs after every task merge.
# Must be idempotent, non-interactive, and fast.
set -euo pipefail

echo "=== Post-merge setup ==="

# 1. Install / update frontend Node dependencies
echo "Installing frontend dependencies..."
cd frontend
npm install --legacy-peer-deps --no-audit --no-fund
# Re-install sparse-bitfield which mongodb@6.x needs as an explicit dep.
# --no-save avoids mutating package.json/lockfile as a side effect.
npm install sparse-bitfield --no-save --legacy-peer-deps --no-audit --no-fund
cd ..

# 2. Install / update backend Python dependencies
echo "Installing backend dependencies..."
cd backend
pip install -q -r requirements.txt
cd ..

echo "=== Post-merge setup complete ==="

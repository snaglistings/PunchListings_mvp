#!/bin/bash
# Local development MongoDB only. Never remove locks, repair, or change database paths.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
MODE=${1:-watch}
# Serialize starts even across separate launcher invocations.
exec 8>"$ROOT/.git/punchlistings-mongo.lock"
probe() {
  python3 - <<'PY'
import socket
with socket.socket() as s:
    s.settimeout(1)
    raise SystemExit(s.connect_ex(('127.0.0.1',27017)) != 0)
PY
}
ensure() {
  flock -x 8
  if probe; then flock -u 8; return 0; fi
  if pgrep -x mongod >/dev/null; then
    echo '[mongo watchdog] mongod exists but is not accepting connections; refusing competing startup' >&2
    flock -u 8; return 1
  fi
  if ! command -v mongod >/dev/null; then flock -u 8; return 1; fi
  if [ ! -d /tmp/mongodb/data ]; then
    echo '[mongo watchdog] existing database directory missing; refusing automatic initialization' >&2
    flock -u 8; return 1
  fi
  echo '[mongo watchdog] Starting MongoDB using existing data directory'
  if ! mongod --dbpath /tmp/mongodb/data --bind_ip 127.0.0.1 --port 27017 --fork --logpath /tmp/mongodb/mongod.log --quiet 8>&-; then
    flock -u 8; return 1
  fi
  for i in {1..15}; do
    if probe; then flock -u 8; echo '[mongo watchdog] Port 27017 accepting connections'; return 0; fi
    sleep 1
  done
  flock -u 8; return 1
}
if [ "$MODE" = ensure ]; then ensure; exit; fi
if [ "$MODE" != watch ]; then exit 2; fi
failures=0
while sleep 10; do
  if probe; then failures=0; continue; fi
  if [ "$failures" -ge 3 ]; then
    echo '[mongo watchdog] Recovery limit reached; inspect /tmp/mongodb/mongod.log. No further automatic starts.' >&2
    exit 1
  fi
  failures=$((failures+1))
  echo "[mongo watchdog] Database port unavailable; recovery attempt $failures/3" >&2
  ensure || true
  sleep 20
done

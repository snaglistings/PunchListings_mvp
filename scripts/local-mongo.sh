#!/bin/bash
# Shared local MongoDB readiness and bounded recovery, without deleting data.
mongo_ready() {
  python3 - <<'PY'
import socket, sys
with socket.socket() as s:
    s.settimeout(0.5)
    sys.exit(0 if s.connect_ex(('127.0.0.1', 27017)) == 0 else 1)
PY
}

_ensure_local_mongo() {
  if mongo_ready; then return 0; fi
  # Do not launch a second daemon while the previous one is shutting down.
  if pgrep -x mongod >/dev/null; then
    echo "[database] Waiting for the existing MongoDB process..."
    for _ in $(seq 1 15); do
      mongo_ready && return 0
      pgrep -x mongod >/dev/null || break
      sleep 1
    done
    if pgrep -x mongod >/dev/null; then
      echo "[database] MongoDB exists but does not accept connections; refusing to launch a second daemon"
      return 1
    fi
  fi
  if [ "${1:-startup}" = recover ] && [ ! -d /tmp/mongodb/data ]; then
    echo "[database] Existing data directory missing; refusing automatic initialization"
    return 1
  fi
  mkdir -p /tmp/mongodb/data
  echo "[database] Starting MongoDB with its existing data directory..."
  if ! mongod \
      --dbpath /tmp/mongodb/data \
      --bind_ip 127.0.0.1 \
      --port 27017 \
      --fork \
      --logpath /tmp/mongodb/mongod.log \
      --logappend \
      --quiet 8>&-; then
    echo "[database] MongoDB startup failed; see /tmp/mongodb/mongod.log"
    return 1
  fi
  for _ in $(seq 1 15); do
    if mongo_ready; then
      echo "[database] MongoDB is accepting connections"
      return 0
    fi
    sleep 1
  done
  echo "[database] MongoDB did not become ready; see /tmp/mongodb/mongod.log"
  return 1
}

# Shared with the compatibility entry point so concurrent callers cannot fork
# competing daemons. Neither the daemon nor app children inherit this lock.
ensure_local_mongo() (
  mkdir -p /tmp/mongodb
  exec 8>/tmp/mongodb/recovery.lock
  flock -x 8
  _ensure_local_mongo "${1:-startup}"
)

watch_local_mongo() {
  local recovery_times=() recent=() stamp
  while sleep 5; do
    mongo_ready && continue
    recent=()
    for stamp in "${recovery_times[@]}"; do
      if (( SECONDS - stamp < 60 )); then recent+=("$stamp"); fi
    done
    recovery_times=("${recent[@]}")
    if (( ${#recovery_times[@]} >= 3 )); then
      echo "[database] Stopping: MongoDB required more than three recoveries within a minute"
      return 1
    fi
    recovery_times+=("$SECONDS")
    echo "[database] MongoDB connection lost; attempting recovery"
    if ! ensure_local_mongo recover; then
      echo "[database] Recovery failed; stopping the app instead of leaving broken API routes running"
      return 1
    fi
    echo "[database] MongoDB recovered; application connections can reconnect"
  done
}

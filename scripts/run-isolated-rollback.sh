#!/bin/bash
# Hosted CI only: no production services, credentials, databases or storage.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${CONFIRM_ISOLATED_STAGING:-}" == true ]] || { echo 'Hosted isolated CI confirmation required' >&2; exit 1; }
ROOT=$(cd "$(dirname "$0")/.." && pwd)
BASE=$(realpath "${1:?baseline worktree required}")
[[ "$BASE" == "$RUNNER_TEMP/rollback-baseline" && "$ROOT" != "$BASE" ]]
[[ "$(git -C "$BASE" rev-parse HEAD)" == 7beb66370af6b8362474116fbf606d688b918a2f ]]
for root in "$ROOT" "$BASE"; do
  for dir in "$root" "$root/frontend" "$root/backend"; do
    for name in .env .env.local .env.production .env.production.local .env.development .env.development.local; do
      [[ ! -e "$dir/$name" ]] || { echo 'Runtime dotenv refused' >&2; exit 1; }
    done
  done
done
python3 - <<'PY'
import socket
for port in (5000,8001,42491):
    with socket.socket() as s:
        s.bind(('127.0.0.1',port))
PY
umask 077
RUN=$(mktemp -d "$RUNNER_TEMP/punchlistings-staging.XXXXXXXX")
mkdir "$RUN/db"
DB_NAME="policy_staging_rollback_${GITHUB_RUN_ID}_$$"
JWT_SECRET=$(python3 -c 'import secrets;print(secrets.token_hex(48))')
safe=(env -i "PATH=$PATH" "HOME=$RUN" "TMPDIR=$RUN" "LANG=C.UTF-8"
 "DB_NAME=$DB_NAME" "MONGO_URL=mongodb://127.0.0.1:42491/$DB_NAME"
 "JWT_SECRET=$JWT_SECRET" "APP_ORIGIN=http://127.0.0.1:5000" "BACKEND_URL=http://127.0.0.1:8001"
 "CONFIRM_ISOLATED_STAGING=true" "LANDING_MEDIA_STORAGE_MODE=isolated-local"
 "TWILIO_MODE=mock" "SMS_LIVE_APPROVED=false" "RESEND_API_KEY=" "STRIPE_API_KEY=" "STRIPE_SECRET_KEY="
 "STRIPE_WEBHOOK_SECRET=" "GROQ_API_KEY=" "OPENAI_API_KEY=" "GOOGLE_AI_API_KEY=")
front='' back='' supervisor=''
stop_group(){ if [[ -n "$1" ]]; then kill -TERM -- "-$1" 2>/dev/null || true; wait "$1" 2>/dev/null || true; fi; }
stop_apps(){ stop_group "$front"; stop_group "$back"; front=''; back=''; }
cleanup(){ if [[ -n "$supervisor" ]]; then kill -TERM "$supervisor" 2>/dev/null || true; wait "$supervisor" 2>/dev/null || true; fi; stop_apps; docker rm -f punchlistings-rollback-ci >/dev/null 2>&1 || true; }
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
start_mongo(){
 docker run -d --rm --user "$(id -u):$(id -g)" --name punchlistings-rollback-ci --network host --mount "type=bind,source=$RUN/db,target=/data/db" mongo:7.0 mongod --bind_ip 127.0.0.1 --port 42491 >/dev/null
 for i in $(seq 1 60); do
   if docker exec punchlistings-rollback-ci mongosh --quiet --port 42491 --eval 'db.adminCommand({ping:1}).ok' 2>/dev/null | grep -qx 1; then return; fi
   sleep 1
 done
 return 1
}
stop_mongo(){ docker stop -t 30 punchlistings-rollback-ci >/dev/null; }
start_front(){ (cd "$1/frontend"; exec setsid "${safe[@]}" npm run start -- -H 127.0.0.1 -p 5000) >"$RUN/frontend.log" 2>&1 & front=$!; }
start_back(){ (cd "$1/backend"; exec setsid "${safe[@]}" python3 -m uvicorn server:app --host 127.0.0.1 --port 8001) >"$RUN/backend.log" 2>&1 & back=$!; }
ready(){
 for i in $(seq 1 60); do
  if curl -fsS --max-time 7 http://127.0.0.1:5000/api/ready >/dev/null 2>&1 && curl -fsS --max-time 5 http://127.0.0.1:8001/openapi.json >/dev/null 2>&1; then return; fi
  sleep 1
 done
 return 1
}
probe(){ (cd "$ROOT/frontend"; "${safe[@]}" node tests/rollback-staging.mjs "$1"); }
start_mongo
(cd "$ROOT/frontend"; "${safe[@]}" node --experimental-default-type=module scripts/initialize-isolated-demo.mjs)
start_back "$ROOT"; start_front "$ROOT"; ready
probe seed
# Freeze writers and shut down Mongo cleanly for a physical, consistent snapshot.
stop_apps; stop_mongo
cp -a "$RUN/db" "$RUN/db-backup"
cp -a "$RUN/media-objects" "$RUN/media-backup"
start_mongo
probe corrupt
stop_mongo
# Replace ONLY private exercise directories, retaining mutated copy for diagnosis.
mv "$RUN/db" "$RUN/db-mutated"; mv "$RUN/media-objects" "$RUN/media-mutated"
cp -a "$RUN/db-backup" "$RUN/db"; cp -a "$RUN/media-backup" "$RUN/media-objects"
start_mongo
start_back "$BASE"; start_front "$BASE"; ready
probe verify
echo 'PASS: pinned rollback application, restored Mongo documents and media bytes'
stop_apps
start_back "$ROOT"; start_front "$ROOT"; ready
probe verify
echo 'PASS: candidate application restored with preserved fixture'
# Simulate independent outages and explicit restart in this dedicated harness.
# This is not a claim that the normal production supervisor was exercised.
stop_group "$front"; front=''
if curl -fsS --max-time 3 http://127.0.0.1:5000/api/ready >/dev/null 2>&1; then exit 1; fi
curl -fsS --max-time 5 http://127.0.0.1:8001/openapi.json >/dev/null
start_front "$ROOT"; ready; probe verify
stop_group "$back"; back=''
if curl -fsS --max-time 3 http://127.0.0.1:8001/openapi.json >/dev/null 2>&1; then exit 1; fi
curl -fsS --max-time 7 http://127.0.0.1:5000/api/ready >/dev/null
start_back "$ROOT"; ready; probe verify
stop_mongo
code=$(curl -sS --max-time 12 -o /dev/null -w '%{http_code}' http://127.0.0.1:5000/api/ready)
[[ "$code" == 503 ]]
start_mongo; ready; probe verify
echo 'PASS: isolated frontend/backend restart and Mongo outage readiness/reconnection'

# Run actual start.sh with real prebuilt services and the existing disposable DB.
stop_apps
(cd "$ROOT"; exec "${safe[@]}" GITHUB_ACTIONS=true PUNCHLISTINGS_ISOLATED_SUPERVISOR=true PUNCHLISTINGS_START_MODE=production bash "$ROOT/start.sh") >"$RUN/supervisor.log" 2>&1 & supervisor=$!
ready; probe verify
service_pid(){
 sed -n "s/.*\\[supervisor\\] $1 started pid=\\([0-9][0-9]*\\).*/\\1/p" "$RUN/supervisor.log" | tail -1
}
terminate_child(){
 local pid=$1
 [[ "$pid" =~ ^[0-9]+$ && "$pid" -gt 1 ]]
 # Only signal a process group whose leader is a direct child of our launcher.
 [[ "$(ps -o ppid= -p "$pid" | tr -d ' ')" == "$supervisor" ]]
 [[ "$(ps -o pgid= -p "$pid" | tr -d ' ')" == "$pid" ]]
 kill -TERM -- "-$pid"
}
await_restart(){
 local name=$1 old=$2 current
 for i in $(seq 1 60); do
  kill -0 "$supervisor"
  current=$(service_pid "$name")
  if [[ -n "$current" && "$current" != "$old" ]]; then ready; return; fi
  sleep 1
 done
 return 1
}
old_front=$(service_pid Next.js); old_back=$(service_pid FastAPI)
terminate_child "$old_front"; await_restart Next.js "$old_front"
[[ "$(service_pid FastAPI)" == "$old_back" ]]; probe verify
new_front=$(service_pid Next.js)
terminate_child "$old_back"; await_restart FastAPI "$old_back"
[[ "$(service_pid Next.js)" == "$new_front" ]]; probe verify
grep -F 'Next.js restart attempt=1/3' "$RUN/supervisor.log"
grep -F 'FastAPI restart attempt=1/3' "$RUN/supervisor.log"
kill -TERM "$supervisor"
status=0; wait "$supervisor" || status=$?
supervisor=''
[[ "$status" == 143 ]]
[[ ! -e "$ROOT/.git/punchlistings-start.pid" ]]
echo 'PASS: actual supervisor independently restarted real frontend and backend; fixture preserved and clean shutdown'

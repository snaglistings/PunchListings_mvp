#!/usr/bin/env bash
set -euo pipefail
: "${GITHUB_ACTIONS:?GitHub disposable runner only}"
[[ "$GITHUB_ACTIONS" == true && "$APP_ENV" == isolated && "$CONFIRM_ISOLATED_STAGING" == true && "$DB_NAME" == policy_staging_mdb_runtime && "$MONGO_URL" == mongodb://127.0.0.1:42491/policy_staging_mdb_runtime ]]
container="$1"
[[ "$container" =~ ^[0-9a-f]{64}$ ]]
[[ "$(docker inspect --format '{{.Config.Image}}' "$container")" == mongo:8.0 ]]
docker port "$container" 27017/tcp | grep -Eq ':42491$'
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export JWT_SECRET="$(node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))")"
export BACKEND_URL=http://127.0.0.1:8001
export APP_ORIGIN=http://127.0.0.1:5000
node "$ROOT/frontend/tests/database-isolated.integration.mjs"
(cd "$ROOT/backend"; exec setsid python -m uvicorn server:app --host 127.0.0.1 --port 8001) >"$RUNNER_TEMP/mdb-backend.log" 2>&1 &
B=$!
(cd "$ROOT/frontend"; exec setsid npm run start -- -H 127.0.0.1 -p 5000) >"$RUNNER_TEMP/mdb-frontend.log" 2>&1 &
F=$!
cleanup(){
  docker start "$container" >/dev/null 2>&1 || true
  kill -- "-$B" "-$F" 2>/dev/null || true
  tail -n 100 "$RUNNER_TEMP/mdb-backend.log" "$RUNNER_TEMP/mdb-frontend.log" || true
}
trap cleanup EXIT
ready(){
 local url="$1"
 for i in $(seq 1 40); do
   if curl -fsS --max-time 15 "$url" 2>/dev/null | grep -q '"database":"ready"'; then return 0; fi
   sleep 1
 done
 return 1
}
ready http://127.0.0.1:8001/api/backend-health
ready http://127.0.0.1:5000/api/health
echo 'PASS actual FastAPI and compiled Next.js database readiness'
for path in seed migrate; do
 [[ "$(curl -sS -o /dev/null --max-time 10 -w '%{http_code}' -X POST "http://127.0.0.1:5000/api/$path")" == 409 ]]
done
echo 'PASS runtime HTTP seed/reset and historical migration denied'
docker stop --time 2 "$container" >/dev/null
for url in http://127.0.0.1:8001/api/backend-health http://127.0.0.1:5000/api/health; do
 [[ "$(curl -sS -o /dev/null --max-time 25 -w '%{http_code}' "$url")" == 503 ]]
done
echo 'PASS actual Mongo outage reports unavailable in both runtimes'
docker start "$container" >/dev/null
ready http://127.0.0.1:8001/api/backend-health
ready http://127.0.0.1:5000/api/health
echo 'PASS both existing application processes recover after Mongo restart'
node --input-type=module -e 'import assert from "node:assert/strict";import {MongoClient} from "mongodb";const client=new MongoClient(process.env.MONGO_URL);try{await client.connect();const db=client.db(process.env.DB_NAME);const p=await db.collection("pro_profiles").findOne({_id:"pro"});assert.equal(p.credits,20);assert.deepEqual(p.paymentGrants,{fixture:20});assert.deepEqual(p.refundGrants,{fixture:2});assert.equal(await db.collection("credits_transactions").countDocuments(),2);assert.equal(await db.collection("users").countDocuments(),1);console.log("PASS fixture accounting and identity unchanged after recovery")}finally{await client.close()}' # executed from frontend by workflow

import test from 'node:test';
import assert from 'node:assert/strict';
import {provisionConfig} from '../lib/staging-provision.mjs';
const env={APP_ENV:'staging',DB_NAME:'punchlistings_staging',DB_EXPECTED_HOST:'pl-staging-01.ygcv3mk.mongodb.net',DB_INSTANCE_ID:'pl-staging-01-v1',MONGO_URL:'mongodb+srv://pl_staging_app:fixture@pl-staging-01.ygcv3mk.mongodb.net/punchlistings_staging?retryWrites=true&w=majority',TWILIO_MODE:'mock',SMS_LIVE_APPROVED:'false',CONFIRM_SYNTHETIC_PROVISION:'true'};
test('only approved exact staging host and user permitted',()=>assert.equal(provisionConfig(env).mode,'staging'));
for(const [label,override] of Object.entries({unconfirmed:{CONFIRM_SYNTHETIC_PROVISION:'false'},wrongUser:{MONGO_URL:env.MONGO_URL.replace('pl_staging_app','other')},wrongHost:{DB_EXPECTED_HOST:'other.mongodb.net',MONGO_URL:env.MONGO_URL.replace(env.DB_EXPECTED_HOST,'other.mongodb.net')},wrongInstance:{DB_INSTANCE_ID:'pl-other-instance'},production:{APP_ENV:'production'},local:{MONGO_URL:'mongodb://localhost:27017'},provider:{GROQ_API_KEY:'fixture'}}))test('reject '+label,()=>assert.throws(()=>provisionConfig({...env,...override})));

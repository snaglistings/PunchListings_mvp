import test from 'node:test';
import assert from 'node:assert/strict';
import {preactivationReview} from '../lib/production-preactivation.mjs';
import {expectedManifestHash} from '../lib/database-config.mjs';
const sha='a'.repeat(40);
const base={APP_ENV:'production',NODE_ENV:'production',DB_NAME:'punchlistings_prod',MONGO_URL:'mongodb+srv://fixture:fixture@production.example.mongodb.net/punchlistings_prod?retryWrites=true&w=majority',DB_EXPECTED_HOST:'production.example.mongodb.net',DB_INSTANCE_ID:'pl-production-fixture',APP_ORIGIN:'https://example.test',CORS_ORIGINS:'https://example.test',JWT_SECRET:'0'.repeat(64),PUNCHLISTINGS_BUILD_SHA:sha,TWILIO_MODE:'mock',SMS_LIVE_APPROVED:'false'};
test('preactivation configuration checks valid target without asserting runtime or owner readiness',()=>{
 const r=preactivationReview(base,sha);assert.equal(r.pass,true);assert.ok(r.notVerified.includes('owner approval'));
 assert.doesNotMatch(JSON.stringify(r),/fixture|mongodb\.net|example\.test|0000000000/);
});
test('preactivation rejects wrong database, origin, declaration, provider and override without leaking inputs',()=>{
 for(const patch of [{DB_NAME:'punchlistings'},{MONGO_URL:'mongodb://localhost:27017'},{APP_ORIGIN:'http://example.test'},{CORS_ORIGINS:'*'},{JWT_SECRET:'private-short'},{PUNCHLISTINGS_BUILD_SHA:'b'.repeat(40)},{GROQ_API_KEY:'private-secret'},{GOOGLE_OAUTH_MODE:'live'},{EMAIL_PROVIDER_ENABLED:'true'},{STRIPE_ENABLE_CASHAPP:'1'},{CONFIRM_ISOLATED_STAGING:'true'},{LANDING_MEDIA_STORAGE_MODE:'isolated-local'}]){
  const r=preactivationReview({...base,...patch},sha);assert.equal(r.pass,false,JSON.stringify(patch));assert.doesNotMatch(JSON.stringify(r),/private-secret|private-short/);
 }
});
test('staging preactivation requires exact expected manifest rather than merely a valid URI',()=>{
 const staging={...base,APP_ENV:'staging',DB_NAME:'punchlistings_staging',MONGO_URL:'mongodb+srv://fixture:fixture@staging.example.mongodb.net/punchlistings_staging?retryWrites=true&w=majority&authSource=admin',DB_EXPECTED_HOST:'staging.example.mongodb.net',DB_INSTANCE_ID:'pl-staging-fixture'};
 assert.equal(preactivationReview(staging,sha).pass,false);
 const DB_EXPECTED_MANIFEST_HASH=expectedManifestHash({mode:'staging',name:staging.DB_NAME,host:staging.DB_EXPECTED_HOST,instance:staging.DB_INSTANCE_ID});
 assert.equal(preactivationReview({...staging,DB_EXPECTED_MANIFEST_HASH},sha).pass,true);
});

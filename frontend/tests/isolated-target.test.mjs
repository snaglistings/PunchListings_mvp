import test from 'node:test';import assert from 'node:assert/strict';import {isolatedTarget} from './isolated-target.mjs';
test('browser target requires exact isolated settings',()=>{
 const env={CONFIRM_ISOLATED_STAGING:'true',DB_NAME:'policy_staging_fixture',MONGO_URL:'mongodb://127.0.0.1:42491/policy_staging_fixture',APP_ORIGIN:'http://127.0.0.1:5000'};
 assert.equal(isolatedTarget(env).dbName,env.DB_NAME);
 for(const bad of [{CONFIRM_ISOLATED_STAGING:'false'},{DB_NAME:'production'},{MONGO_URL:'mongodb://127.0.0.1:27017/policy_staging_fixture'},{APP_ORIGIN:'https://example.com'}])assert.throws(()=>isolatedTarget({...env,...bad}));
});

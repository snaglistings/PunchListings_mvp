import test from 'node:test';import assert from 'node:assert/strict';import {isolatedTarget} from './isolated-target.mjs';
test('browser target requires exact isolated settings',()=>{
 const env={CONFIRM_ISOLATED_STAGING:'true',DB_NAME:'policy_staging_fixture',MONGO_URL:'mongodb://127.0.0.1:42491/policy_staging_fixture',APP_ORIGIN:'http://127.0.0.1:5000'};
 assert.equal(isolatedTarget(env).dbName,env.DB_NAME);
 assert.equal(isolatedTarget({...env,APP_ORIGIN:'http://127.0.0.1:5001'}).base,'http://127.0.0.1:5001');
 for(const bad of [{CONFIRM_ISOLATED_STAGING:'false'},{DB_NAME:'production'},{MONGO_URL:'mongodb://127.0.0.1:27017/policy_staging_fixture'},{APP_ORIGIN:'https://example.com'},{APP_ORIGIN:'http://localhost:5000'},{APP_ORIGIN:'http://127.0.0.1:5000/private'}])assert.throws(()=>isolatedTarget({...env,...bad}));
});

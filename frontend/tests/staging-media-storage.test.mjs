import test from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';import {stagingMediaRoot,localMediaStorage} from '../lib/staging-media-storage.mjs';
test('local storage requires exact isolated runtime and blocks traversal',async()=>{
 const env={LANDING_MEDIA_STORAGE_MODE:'isolated-local',CONFIRM_ISOLATED_STAGING:'true',APP_ORIGIN:'http://127.0.0.1:5000',DB_NAME:'policy_staging_fixture',MONGO_URL:'mongodb://127.0.0.1:42491/policy_staging_fixture',TWILIO_MODE:'mock',SMS_LIVE_APPROVED:'false',TMPDIR:'/tmp/punchlistings-staging.fixture'};
 assert.equal(stagingMediaRoot(env),'/tmp/punchlistings-staging.fixture/media-objects');assert.equal(stagingMediaRoot({}),null);
 assert.equal(stagingMediaRoot({...env,APP_ORIGIN:'http://127.0.0.1:5001'}),'/tmp/punchlistings-staging.fixture/media-objects');
 for(const bad of [{CONFIRM_ISOLATED_STAGING:'false'},{DB_NAME:'production'},{MONGO_URL:'mongodb://127.0.0.1:27017/policy_staging_fixture'},{LANDING_MEDIA_BUCKET_ID:'live'},{TMPDIR:'/tmp'},{SMS_LIVE_APPROVED:'true'}])assert.throws(()=>stagingMediaRoot({...env,...bad}));
 const root=await mkdtemp(join(tmpdir(),'media-test-'));try{
 const s=localMediaStorage(root),key='landing-page/test.png';assert.equal((await s.uploadFromBytes(key,Buffer.from('fixture'))).ok,true);assert.equal((await s.uploadFromBytes(key,Buffer.from('overwrite'))).ok,false);
 assert.equal((await s.uploadFromBytes('landing-page/../../escape.png',Buffer.from('x'))).ok,false);
 const chunks=[];for await(const chunk of s.downloadAsStream(key))chunks.push(chunk);assert.equal(Buffer.concat(chunks).toString(),'fixture');
 assert.equal((await s.exists(key)).value,true);assert.equal((await s.delete(key)).ok,true);assert.equal((await s.exists(key)).value,false);
 }finally{await rm(root,{recursive:true,force:true});}
});

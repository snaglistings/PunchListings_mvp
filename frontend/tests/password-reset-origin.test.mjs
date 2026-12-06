import test from 'node:test';
import assert from 'node:assert/strict';
import {passwordResetOrigin,documentLinkOrigin} from '../lib/password-reset-origin.mjs';
test('password reset origin requires configured HTTPS in production',()=>{
 assert.equal(passwordResetOrigin('https://punchlistings.com','production'),'https://punchlistings.com');
 for(const value of [undefined,'','http://punchlistings.com','https://evil.test@punchlistings.com','https://punchlistings.com/reset','https://punchlistings.com/?a=1','https://punchlistings.com/#foo'])assert.equal(passwordResetOrigin(value,'production'),null);
});
test('local HTTP reset origin is development only',()=>{
 assert.equal(passwordResetOrigin('http://localhost:5000','development'),'http://localhost:5000');
 assert.equal(passwordResetOrigin('http://localhost:5000','production'),null);
 assert.equal(passwordResetOrigin('http://external.test','development'),null);
});

test('document link loopback exception requires isolated fixture and mock delivery',()=>{
 const env={CONFIRM_ISOLATED_STAGING:'true',DB_NAME:'policy_staging_fixture',MONGO_URL:'mongodb://127.0.0.1:42491/policy_staging_fixture',TWILIO_MODE:'mock',SMS_LIVE_APPROVED:'false',RESEND_API_KEY:''};
 const origin='http://127.0.0.1:5000';assert.equal(documentLinkOrigin(origin,'production',env),origin);
 for(const bad of [{CONFIRM_ISOLATED_STAGING:'false'},{DB_NAME:'punchlistings'},{MONGO_URL:'mongodb://127.0.0.1:27017/policy_staging_fixture'},{TWILIO_MODE:'live'},{SMS_LIVE_APPROVED:'true'},{RESEND_API_KEY:'fixture'}])assert.equal(documentLinkOrigin(origin,'production',{...env,...bad}),null);
 assert.equal(documentLinkOrigin('http://external.test','production',env),null);assert.equal(passwordResetOrigin(origin,'production'),null);
});

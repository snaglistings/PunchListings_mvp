import test from 'node:test';
import assert from 'node:assert/strict';
import {passwordResetOrigin} from '../lib/password-reset-origin.mjs';
test('password reset origin requires configured HTTPS in production',()=>{
 assert.equal(passwordResetOrigin('https://punchlistings.com','production'),'https://punchlistings.com');
 for(const value of [undefined,'','http://punchlistings.com','https://evil.test@punchlistings.com','https://punchlistings.com/reset','https://punchlistings.com/?a=1','https://punchlistings.com/#foo'])assert.equal(passwordResetOrigin(value,'production'),null);
});
test('local HTTP reset origin is development only',()=>{
 assert.equal(passwordResetOrigin('http://localhost:5000','development'),'http://localhost:5000');
 assert.equal(passwordResetOrigin('http://localhost:5000','production'),null);
 assert.equal(passwordResetOrigin('http://external.test','development'),null);
});

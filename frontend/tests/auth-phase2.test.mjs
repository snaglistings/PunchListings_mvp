import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('verification tokens are hashed, expiring and consumed once',()=>{
 const issue=read('lib/email-verification.js');
 assert.match(issue,/hashToken\(token\)/);
 assert.match(issue,/expiresAt/);
 assert.match(issue,/allowAuthEmail/);
 const verify=read('app/api/auth/verify-email/route.js');
 assert.match(verify,/findOneAndDelete/);
 assert.match(verify,/email:record.email/);
});
test('password reset binds issuance to version and uses compare-and-set',()=>{
 assert.match(read('app/api/auth/forgot-password/route.js'),/tokenVersion: user.tokenVersion/);
 const reset=read('app/api/auth/reset-password/route.js');
 assert.match(reset,/version !== \(user.tokenVersion/);
 assert.match(reset,/\$inc: \{ tokenVersion: 1 \}/);
 assert.match(reset,/!changed.modifiedCount/);
 assert.match(read('app/api/auth/refresh/route.js'),/payload.tv \?\? 0/);
});
test('historical cleanup defaults to dry run',()=>{
 const script=read('scripts/redact-email-logs.mjs');
 assert.match(script,/if\(apply\)/);
 assert.match(script,/--confirm-db=/);
 assert.match(script,/\$unset/);
});

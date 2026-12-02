import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('email opt-in and verified recipient guards',()=>{
 const s=read('lib/job-email.js');
 assert.match(s,/emailVerified:true/);
 assert.match(s,/emailPreferences\?\.\[name\]!==true/);
 assert.match(s,/TRANSACTIONAL_EMAIL_ENABLED/);
});
test('chat membership and sender identity guards',()=>{
 const s=read('app/api/chat/messages/route.js');
 assert.match(s,/participants:actor\?\.id/);
 assert.match(s,/actor.id!==senderId/);
});
test('reminders require confirmed appointments and explicit timestamps',()=>{
 const s=read('app/api/admin/appointment-reminders/route.js');
 assert.match(s,/requireAdmin/);
 assert.match(s,/status:'confirmed',startsAt/);
});

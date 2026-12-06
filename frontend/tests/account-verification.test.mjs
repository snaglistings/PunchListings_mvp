import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizePhone,newChallenge,checkCode,canSend,TTL_MS,COOLDOWN_MS,WINDOW_MS,MAX_ATTEMPTS,MAX_SENDS,contactVerified,professionalVerification} from '../lib/account-verification.mjs';
const secret='fixture-secret-not-production',id='client:test:email',destination='test@example.test',now=1700000000000;
test('phone normalization accepts US and international E.164 and rejects invalid input',()=>{
 assert.equal(normalizePhone('(404) 555-0123'),'+14045550123');
 assert.equal(normalizePhone('+44 20 7946 0958'),'+442079460958');
 for(const value of ['123','hello','+0123456789',{},null,'+1234567890123456'])assert.equal(normalizePhone(value),'');
});
test('verification code is six digits, protected, scoped and single use',()=>{
 const {code,record}=newChallenge(secret,id,destination,now);
 assert.match(code,/^\d{6}$/);
 assert.notEqual(record.hash,code);
 assert.equal(checkCode(secret,id,record,code,now),false,'provider must accept first');
 record.state='ready';
 assert.equal(checkCode(secret,id,record,code,now),true);
 assert.equal(checkCode(secret,'client:other:email',record,code,now),false);
 assert.equal(checkCode(secret,id,{...record,destination:'other@example.test'},code,now),false);
 assert.equal(checkCode(secret,id,record,code,now+TTL_MS),false);
 assert.equal(checkCode(secret,id,{...record,attempts:MAX_ATTEMPTS},code,now),false);
 assert.equal(checkCode(secret,id,{...record,state:'used'},code,now),false);
 assert.equal(checkCode(secret,id,record,code==='000000'?'000001':'000000',now),false);
});
test('cooldown and hourly send cap survive resend',()=>{
 let record;
 for(let i=0;i<MAX_SENDS;i++){
  const at=now+i*COOLDOWN_MS;
  assert.equal(canSend(record,at),true);
  record=newChallenge(secret,id,destination,at,record).record;
  assert.equal(canSend(record,at+COOLDOWN_MS-1),false);
 }
 assert.equal(record.sendCount,MAX_SENDS);
 assert.equal(canSend(record,now+MAX_SENDS*COOLDOWN_MS),false);
 assert.equal(canSend(record,now+WINDOW_MS),true);
 assert.equal(newChallenge(secret,id,destination,now+WINDOW_MS,record).record.sendCount,1);
});

test('professional legacy flags require contact-bound evidence',()=>{
 const p={email:'pro@example.test',phone:'+14045550123',verifiedEmail:true,verifiedPhone:true};
 assert.equal(professionalVerification(p).verifiedEmail,false);
 assert.equal(professionalVerification(p).verifiedPhone,false);
 const verified={...p,verifiedEmailAt:new Date(),verifiedEmailDestination:p.email,verifiedPhoneAt:new Date(),verifiedPhoneDestination:p.phone};
 assert.equal(contactVerified(verified,'email'),true);
 assert.equal(contactVerified(verified,'phone'),true);
 assert.equal(contactVerified({...verified,email:'changed@example.test'},'email'),false);
 assert.equal(contactVerified({...verified,phone:'+14045550124'},'phone'),false);
 assert.equal(contactVerified({role:'client',email:p.email,verifiedEmail:true},'email'),true);
});
test('professional and homeowner challenges are not interchangeable',()=>{
 const {code,record}=newChallenge(secret,'pro:same:email',destination,now);
 record.state='ready';
 assert.equal(checkCode(secret,'pro:same:email',record,code,now),true);
 assert.equal(checkCode(secret,'client:same:email',record,code,now),false);
});

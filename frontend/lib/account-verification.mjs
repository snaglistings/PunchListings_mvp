import {randomInt,randomUUID,createHmac,timingSafeEqual} from 'node:crypto';
export const TTL_MS=10*60*1000;
export const COOLDOWN_MS=60*1000;
export const WINDOW_MS=60*60*1000;
export const MAX_SENDS=5;
export const MAX_ATTEMPTS=5;
export function normalizePhone(value){
 if(typeof value!=='string'||value.length>40)return '';
 const clean=value.trim().replace(/[\s().-]/g,'');
 const phone=/^\d{10}$/.test(clean)?'+1'+clean:/^1\d{10}$/.test(clean)?'+'+clean:clean;
 return /^\+[1-9]\d{7,14}$/.test(phone)?phone:'';
}
export function codeDigest(secret,id,nonce,destination,code){
 if(!secret)throw Error('Verification secret not configured');
 return createHmac('sha256',secret).update(JSON.stringify(['account-verification-v1',id,nonce,destination,code])).digest('hex');
}
export function newChallenge(secret,id,destination,now,previous){
 const code=String(randomInt(0,1000000)).padStart(6,'0'),nonce=randomUUID();
 const inWindow=previous&&now-Number(previous.windowStart)<WINDOW_MS;
 return {code,record:{nonce,destination,hash:codeDigest(secret,id,nonce,destination,code),createdAt:new Date(now),expiresAt:new Date(now+TTL_MS),windowStart:inWindow?previous.windowStart:now,sendCount:inWindow?(previous.sendCount||0)+1:1,attempts:0,state:'sending'}};
}
export function canSend(previous,now){
 return !previous||((now-new Date(previous.createdAt).getTime()>=COOLDOWN_MS)&&(now-Number(previous.windowStart)>=WINDOW_MS||previous.sendCount<MAX_SENDS));
}
export function checkCode(secret,id,record,code,now){
 if(!record||record.state!=='ready'||record.attempts>=MAX_ATTEMPTS||!(new Date(record.expiresAt).getTime()>now)||typeof code!=='string'||!/^\d{6}$/.test(code)||! /^[a-f0-9]{64}$/.test(record.hash||''))return false;
 return timingSafeEqual(Buffer.from(record.hash,'hex'),Buffer.from(codeDigest(secret,id,record.nonce,record.destination,code),'hex'));
}

 // Legacy professional flags were not necessarily backed by a challenge.
 export function contactVerified(account,channel){
  const field=channel==='email'?'verifiedEmail':'verifiedPhone';
  const destination=channel==='email'?account?.email:normalizePhone(account?.phone);
  return !!destination&&account?.[field]===true&&(account?.role==='client'||(!!account?.[field+'At']&&account?.[field+'Destination']===destination));
 }
 export function professionalVerification(profile){
  return {...profile,verifiedEmail:contactVerified(profile,'email'),verifiedPhone:contactVerified(profile,'phone')};
 }

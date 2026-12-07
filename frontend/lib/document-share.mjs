import {randomBytes,createHash,timingSafeEqual} from 'node:crypto';
export const digestShareToken=token=>createHash('sha256').update(token).digest('hex');
export function newShareToken(now=Date.now()){
 const token=randomBytes(32).toString('base64url');
 return {token,hash:digestShareToken(token),expiresAt:new Date(now+7*86400000)};
}
export function validShareToken(doc,token,now=Date.now()){
 if(!doc||doc.clientId||doc.leadId||typeof token!=='string'||! /^[A-Za-z0-9_-]{43}$/.test(token)||! /^[a-f0-9]{64}$/.test(doc.shareTokenHash||'')||!(new Date(doc.shareExpiresAt).getTime()>now))return false;
 return timingSafeEqual(Buffer.from(doc.shareTokenHash,'hex'),Buffer.from(digestShareToken(token),'hex'));
}

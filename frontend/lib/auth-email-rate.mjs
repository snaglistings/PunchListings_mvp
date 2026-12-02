import {createHash} from 'node:crypto';
export async function allowAuthEmail(D, scope, email, now=Date.now()) {
  const windowMs=15*60*1000;
  const bucket=Math.floor(now/windowMs);
  const c=D.collection('auth_email_limits');
  await c.createIndex({expiresAt:1},{expireAfterSeconds:0});
  for(const [identity,limit] of [['global',300],['address:'+email,3]]) {
    const id=createHash('sha256').update(JSON.stringify([scope,identity,bucket])).digest('hex');
    try {
      await c.updateOne({_id:id,count:{$lt:limit}},{$inc:{count:1},$setOnInsert:{expiresAt:new Date((bucket+2)*windowMs)}},{upsert:true});
    } catch(e) { if(e.code===11000) return false; throw e; }
  }
  return true;
}

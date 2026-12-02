import { createHash } from 'node:crypto';
import { getDb } from './mongodb';
import { renderTemplate } from './transactional-templates.mjs';

export async function sendTransactional({ name, eventId, to, firstName, path }) {
  if (process.env.TRANSACTIONAL_EMAIL_ENABLED !== 'true') return {status:'disabled'};
  if (!eventId || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) throw new Error('Invalid email event');
  const {subject,text,html} = renderTemplate(name,{firstName,path},process.env.APP_ORIGIN);
  const key = createHash('sha256').update(JSON.stringify([name,eventId,to.toLowerCase()])).digest('hex');
  const D = await getDb();
  const logs = D.collection('transactional_email_logs');
  if (!process.env.RESEND_API_KEY || !process.env.RESEND_FROM_EMAIL) throw new Error('Email configuration missing');
  try {
    await logs.insertOne({_id:key,template:name,status:'sending',attempts:0,createdAt:new Date()});
  } catch(e) {
    if(e.code === 11000) return {status:'duplicate'};
    throw e;
  }
  for(let attempt=1;attempt<=3;attempt++) {
    await logs.updateOne({_id:key},{$set:{attempts:attempt,updatedAt:new Date()}});
    let response;
    try {
      response = await fetch('https://api.resend.com/emails',{
        method:'POST',headers:{Authorization:'Bearer '+process.env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':key},
        body:JSON.stringify({from:process.env.RESEND_FROM_EMAIL,to:[to],subject,text,html}),
        signal:AbortSignal.timeout(8000)
      });
      if(response.ok) {
        const data=await response.json();
        await logs.updateOne({_id:key},{$set:{status:'accepted',providerId:data.id,updatedAt:new Date()}});
        return {status:'accepted'};
      }
      if(response.status !== 429 && response.status < 500) {
        await logs.updateOne({_id:key},{$set:{status:'rejected',httpStatus:response.status,updatedAt:new Date()}});
        return {status:'rejected'};
      }
    } catch { /* ambiguous provider response; retry with identical key */ }
    if(attempt<3) await new Promise(resolve=>setTimeout(resolve,500*2**(attempt-1)));
  }
  await logs.updateOne({_id:key},{$set:{status:'uncertain',updatedAt:new Date()}});
  return {status:'uncertain'};
}

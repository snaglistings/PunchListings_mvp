import {createHash,randomUUID} from 'node:crypto';
export function queueKey(event){return createHash('sha256').update(JSON.stringify([event.name,event.eventId,event.userId])).digest('hex');}
export async function enqueueEmail(D,event,session){
 const now=new Date();
 await D.collection('email_outbox').updateOne({_id:queueKey(event)},{$setOnInsert:{...event,status:'pending',attempts:0,createdAt:now,nextAt:now}},{upsert:true,...(session?{session}:{})});
}
export async function drainEmail(D,deliver,limit=20){
 const c=D.collection('email_outbox');let processed=0;
 for(let i=0;i<limit;i++){
 const now=new Date(),lease=randomUUID();
 const row=await c.findOneAndUpdate({attempts:{$lt:5},nextAt:{$lte:now},$or:[{status:'pending'},{status:'working',leaseUntil:{$lte:now}}]},{$set:{status:'working',lease,leaseUntil:new Date(+now+120000)},$inc:{attempts:1}},{returnDocument:'after'});
 if(!row)break;
 let status='pending';
 try{const result=await deliver(row);status=['accepted','duplicate','rejected','uncertain','disabled','skipped'].includes(result?.status)?result.status:'pending';}catch{}
 if(status==='pending'&&row.attempts>=5)status='failed';
 await c.updateOne({_id:row._id,lease},{$set:{status,nextAt:new Date(Date.now()+60000*row.attempts),updatedAt:new Date()},$unset:{lease:'',leaseUntil:''}});
 processed++;
 }
 await c.updateMany({status:'working',attempts:{$gte:5},leaseUntil:{$lte:new Date()}},{$set:{status:'uncertain'}});
 return processed;
}

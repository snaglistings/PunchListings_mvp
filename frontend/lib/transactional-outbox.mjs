import {randomUUID} from 'node:crypto';
import {assertRuntime} from './build-safety.mjs';
const validString=v=>typeof v==='string'&&v.length>0&&v.length<=255;
// Claim once. Expired in-flight sends become uncertain; they are NEVER automatically
// replayed because an acknowledgement can be lost after provider acceptance.
export async function drainOutbox(D,scope,resolveRecipient,deliver,{limit=5,clock=()=>new Date()}={}){
 assertRuntime('Transactional email drain');
 if(!Number.isSafeInteger(limit)||limit<1||limit>25||typeof deliver!=='function'||typeof resolveRecipient!=='function')throw Error('Invalid receipt drain');
 const c=D.collection('email_outbox');let processed=0;
 await c.updateMany({...scope,status:'working',leaseUntil:{$lte:clock()}},{$set:{status:'uncertain',updatedAt:clock()},$unset:{lease:'',leaseUntil:''}});
 for(let i=0;i<limit;i++){
  const now=clock(),lease=randomUUID();
  const row=await c.findOneAndUpdate({...scope,status:'pending',attempts:0,nextAt:{$lte:now}},
    {$set:{status:'working',lease,leaseUntil:new Date(+now+120000),updatedAt:now},$inc:{attempts:1}},{sort:{createdAt:1},returnDocument:'after'});
  if(!row)break;
  let status='uncertain',providerId=null;
  try{
   const recipient=await resolveRecipient(D,row);
   if(!recipient)status='skipped';
   else{
    const result=await deliver(recipient,row);
    if(result?.status==='sent'&&result.mock===false&&validString(result.msgId)){status='accepted';providerId=result.msgId;}
    else if(result?.status==='simulated'&&result.mock===true)status='disabled';
   }
  }catch{/* unknown outcome remains held; do not resend */}
  const updated=await c.updateOne({_id:row._id,status:'working',lease},{$set:{status,providerId,updatedAt:clock()},$unset:{lease:'',leaseUntil:''}});
  if(updated.matchedCount!==1)throw Error('Email delivery acknowledgement requires reconciliation');
  processed++;
 }
 return processed;
}

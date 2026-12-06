import {createHash,randomUUID,timingSafeEqual} from 'node:crypto';
import {assertRuntime} from './build-safety.mjs';
import {contactVerified} from './account-verification.mjs';

export const receiptKey=(sessionId,userId)=>createHash('sha256').update(JSON.stringify(['credit-purchase',sessionId,userId])).digest('hex');
const validString=v=>typeof v==='string'&&v.length>0&&v.length<=255;
const sameId=(a,b)=>a!=null&&b!=null&&(a===b||(typeof a.equals==='function'&&a.equals(b)));
const one=async(D,name,q)=>{const rows=await D.collection(name).find(q).limit(2).toArray();return rows.length===1?rows[0]:null;};

export function receiptWorkerAuthorized(header,secret){
 if(typeof secret!=='string'||secret.length<32||typeof header!=='string')return false;
 const a=Buffer.from(header),b=Buffer.from('Bearer '+secret);return a.length===b.length&&timingSafeEqual(a,b);
}
export function receiptDeliveryEnabled(env=process.env){
 if(env.APP_ENV!=='production'||env.NODE_ENV!=='production'||env.TRANSACTIONAL_EMAIL_ENABLED!=='true'||env.PAYMENT_RECEIPT_EMAIL_ENABLED!=='true'||!env.RESEND_API_KEY||!env.RESEND_FROM_EMAIL)return false;
 try{const u=new URL(env.APP_ORIGIN);return u.protocol==='https:'&&!u.username&&!u.password;}catch{return false;}
}
export async function resolveReceiptRecipient(D,row){
 if(row?.receiptVersion!==1||row.name!=='credit-purchase'||row.path!=='/pro/wallet'||!validString(row.eventId)||!validString(row.userId)
  ||row._id!==receiptKey(row.eventId,row.userId)||row.liveMode!==true)return null; // no test checkout can contact a real inbox
 const txn=await one(D,'payment_transactions',{sessionId:row.eventId});
 if(!txn||!sameId(txn._id,row.paymentDocumentId)||txn.userId!==row.userId||txn.fulfillmentVersion!==1||txn.receiptIntentVersion!==1
  ||txn.fulfillmentState!=='completed'||txn.status!=='complete'||txn.paymentStatus!=='paid'||txn.liveMode!==true
  ||!(txn.verifiedAt instanceof Date)||!Number.isSafeInteger(txn.credits)||txn.credits<=0
  ||!sameId(txn.grantProfileDocumentId,row.profileDocumentId))return null;
 const key=createHash('sha256').update(row.eventId).digest('hex');
 const pro=await one(D,'pro_profiles',{id:txn.proId,userId:row.userId});
 if(!pro||!sameId(pro._id,row.profileDocumentId)||pro.paymentGrants?.[key]!==txn.credits)return null;
 const ledger=await one(D,'credits_transactions',{$or:[{_id:'stripe:'+key+':purchase'},{stripeSessionId:row.eventId}]});
 if(!ledger||ledger._id!=='stripe:'+key+':purchase'||ledger.proId!==txn.proId||ledger.amount!==txn.credits||ledger.stripeSessionId!==row.eventId
  ||ledger.type!=='purchase'||ledger.status!=='paid'||ledger.packageId!==txn.packageId)return null;
 const user=await one(D,'users',{id:row.userId});
 if(!user||user.role!=='pro'||(user.status!=null&&user.status!=='active')||!contactVerified(user,'email')
  ||user.emailPreferences?.['credit-purchase']!==true||!/^\S+@\S+\.\S+$/.test(user.email)||/[\r\n]/.test(user.email))return null;
 return {to:user.email};
}

// Claim once. Expired in-flight sends become uncertain; they are NEVER automatically
// replayed because an acknowledgement can be lost after provider acceptance.
export async function drainReceiptEmail(D,deliver,{limit=5,clock=()=>new Date()}={}){
 assertRuntime('Receipt email drain');
 if(!Number.isSafeInteger(limit)||limit<1||limit>25||typeof deliver!=='function')throw Error('Invalid receipt drain');
 const c=D.collection('email_outbox');let processed=0;
 await c.updateMany({name:'credit-purchase',receiptVersion:1,status:'working',leaseUntil:{$lte:clock()}},{$set:{status:'uncertain',updatedAt:clock()},$unset:{lease:'',leaseUntil:''}});
 for(let i=0;i<limit;i++){
  const now=clock(),lease=randomUUID();
  const row=await c.findOneAndUpdate({name:'credit-purchase',receiptVersion:1,status:'pending',attempts:0,nextAt:{$lte:now}},
    {$set:{status:'working',lease,leaseUntil:new Date(+now+120000),updatedAt:now},$inc:{attempts:1}},{sort:{createdAt:1},returnDocument:'after'});
  if(!row)break;
  let status='uncertain',providerId=null;
  try{
   const recipient=await resolveReceiptRecipient(D,row);
   if(!recipient)status='skipped';
   else{
    const result=await deliver(recipient,row);
    if(result?.status==='sent'&&result.mock===false&&validString(result.msgId)){status='accepted';providerId=result.msgId;}
    else if(result?.status==='simulated'&&result.mock===true)status='disabled';
   }
  }catch{/* unknown outcome remains held; do not resend */}
  const updated=await c.updateOne({_id:row._id,status:'working',lease},{$set:{status,providerId,updatedAt:clock()},$unset:{lease:'',leaseUntil:''}});
  if(updated.matchedCount!==1)throw Error('Receipt delivery acknowledgement requires reconciliation');
  processed++;
 }
 return processed;
}

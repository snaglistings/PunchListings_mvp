import {createHash,timingSafeEqual} from 'node:crypto';
import {drainOutbox} from './transactional-outbox.mjs';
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

export const drainReceiptEmail=(D,deliver,options)=>drainOutbox(D,{name:'credit-purchase',receiptVersion:1},resolveReceiptRecipient,deliver,options);

import {createHash} from 'node:crypto';
export class AdjustmentError extends Error{
 constructor(message,status=409,terminal=false){super(message);this.status=status;this.terminal=terminal;}
}
const keyFor=id=>createHash('sha256').update(id).digest('hex');
const validId=x=>typeof x==='string'&&x.length>0&&x.length<=128;
const types=['admin_grant','admin_deduct','refund','promo'];
export function adjustmentInput(body){
 if(!body||typeof body!=='object'||Array.isArray(body))throw new AdjustmentError('Invalid adjustment',400);
 const {operationId,proId,amount,reason='',type='admin_grant'}=body;
 if(!validId(proId)||typeof operationId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(operationId)||!Number.isSafeInteger(amount)||amount===0||Math.abs(amount)>100000||!types.includes(type)||typeof reason!=='string'||reason.length>1000)throw new AdjustmentError('Invalid adjustment fields',400);
 if((type==='admin_deduct')!==(amount<0))throw new AdjustmentError('Adjustment type must match amount sign',400);
 return {operationId:operationId.toLowerCase(),proId,amount,reason:reason.trim()||'Admin credit adjustment',type};
}
async function once(D,name,id,doc,fields){
 const c=D.collection(name);
 try{await c.updateOne({_id:id},{$setOnInsert:doc},{upsert:true});}catch(e){if(e.code!==11000)throw e;}
 const row=await c.findOne({_id:id});
 if(!row||fields.some(k=>row[k]!==doc[k]))throw Error('Accounting record conflict');
}
export async function completeAdjustment(D,claim){
 if(![1,2].includes(claim.version)||claim._id!==keyFor(claim.operationId)||!validId(claim.userId)||!validId(claim.proId)||!validId(claim.actorId)||!['admin','subAdmin'].includes(claim.actorRole))throw Error('Invalid adjustment claim');
 adjustmentInput(claim);
 const claims=D.collection('admin_credit_adjustments'),profiles=D.collection('pro_profiles');
 const mark='adminAdjustmentGrants.'+claim._id;
 if(claim.state==='rejected')throw new AdjustmentError('Adjustment rejected; review balance and submit a new operation',409,true);
 const candidates=await profiles.find({id:claim.proId}).limit(2).toArray();
 const selected=candidates[0],same=(a,b)=>a===b||!!(a&&b&&a._bsontype===b._bsontype&&typeof a.equals==='function'&&a.equals(b));
 if(candidates.length!==1||selected.userId!==claim.userId||!selected._id||
    (claim.profileRecordId!=null&&!same(selected._id,claim.profileRecordId))||
    (claim.profileRecordId==null&&claim.state!=='completed'&&!selected.adminAdjustmentGrants?.[claim._id]))
  throw Error('Adjustment recipient requires reconciliation');
 const q={_id:selected._id,id:claim.proId,userId:claim.userId};
 if(claim.state==='rejected')throw new AdjustmentError('Adjustment rejected; review balance and submit a new operation',409,true);
 if(claim.state!=='completed'){
  // Persist a terminal outcome atomically with the balance; a failed debit
  // must not become a delayed debit when unrelated credits arrive later.
  let m;
  for(let i=0;i<40;i++){
   const p=await profiles.findOne(q);
   if(!p)throw Error('Adjustment account missing');
   m=p.adminAdjustmentGrants?.[claim._id];
   if(m)break;
   // An old pending debit may already have been refused by the old conditional
   // update. Do not debit it automatically without an immutable outcome marker.
   const valid=Number.isSafeInteger(p.credits)&&p.credits>=0;
   const accepted=valid&&!(claim.version===1&&claim.amount<0)&&Number.isSafeInteger(p.credits+claim.amount)&&p.credits+claim.amount>=0;
   const marker={amount:claim.amount,state:accepted?'accepted':'rejected',reason:accepted?null:claim.version===1&&claim.amount<0?'legacy_pending_requires_review':'insufficient_or_invalid_balance',before:p.credits??null,after:accepted?p.credits+claim.amount:p.credits??null};
   const write=await profiles.updateOne({...q,_id:p._id,[mark]:{$exists:false},credits:p.credits===undefined?{$exists:false}:p.credits},{$set:{[mark]:marker},...(accepted?{$inc:{credits:claim.amount}}:{})});
   if(write.modifiedCount===1){m=marker;break;}
  }
  if(!m||m.amount!==claim.amount)throw Error('Adjustment outcome unavailable');
  if(m.state==='rejected'){
   const id='admin-adjust:'+claim._id+':rejected';
   await once(D,'audit_logs',id,{id,actorId:claim.actorId,actorRole:claim.actorRole,action:'credits.admin_adjust_rejected',target:{type:'pro',id:claim.proId},reason:m.reason,operationId:claim.operationId,at:claim.createdAt},['actorId','action','operationId','reason']);
   await claims.updateOne({_id:claim._id,state:'pending'},{$set:{state:'rejected',rejectionReason:m.reason,completedAt:new Date()},$unset:{nextAttemptAt:1,lastError:1}});
   throw new AdjustmentError('Adjustment rejected; review balance and submit a new operation',409,true);
  }
  if((m.state!==undefined&&m.state!=='accepted')||!Number.isSafeInteger(m.before)||!Number.isSafeInteger(m.after)||m.after-m.before!==claim.amount)throw Error('Adjustment marker conflict');
  const id='admin-adjust:'+claim._id;
  const txn={id,proId:claim.proId,amount:claim.amount,type:claim.type,cost:0,status:'paid',reason:claim.reason,adminId:claim.actorId,operationId:claim.operationId,createdAt:claim.createdAt};
  await once(D,'credits_transactions',id,txn,['proId','amount','type','adminId','operationId']);
  await once(D,'notifications',id+':notice',{id:id+':notice',userId:claim.userId,type:'credit',title:'Administrator credit adjustment',body:claim.reason,link:'/pro/wallet',read:false,createdAt:claim.createdAt},['userId','type']);
  await once(D,'audit_logs',id+':audit',{id:id+':audit',actorId:claim.actorId,actorRole:claim.actorRole,action:'credits.admin_adjust',target:{type:'pro',id:claim.proId},before:{credits:m.before},after:{credits:m.after,delta:claim.amount},operationId:claim.operationId,at:claim.createdAt},['actorId','action','operationId']);
  await claims.updateOne({_id:claim._id,state:'pending'},{$set:{state:'completed',completedAt:new Date()},$unset:{nextAttemptAt:1,lastError:1}});
 }
 const row=await claims.findOne({_id:claim._id}),p=await profiles.findOne(q),transaction=await D.collection('credits_transactions').findOne({_id:'admin-adjust:'+claim._id});
 if(row?.state!=='completed'||!p||!transaction)throw Error('Adjustment completion unavailable');
 return {balance:p.credits,transaction};
}
export async function claimAdjustment(D,actor,body){
 if(!actor||!validId(actor.id)||!['admin','subAdmin'].includes(actor.role))throw new AdjustmentError('forbidden',403);
 const input=adjustmentInput(body),claims=D.collection('admin_credit_adjustments'),key=keyFor(input.operationId);
 let claim=await claims.findOne({_id:key});
 if(!claim){
  const rows=await D.collection('pro_profiles').find({$or:[{id:input.proId},{userId:input.proId}]}).limit(2).toArray();
  if(rows.length!==1||!validId(rows[0].userId)||!validId(rows[0].id))throw new AdjustmentError('Professional account not found or ambiguous',404);
  const p=rows[0];
  const proposed={...input,requestedProId:input.proId,proId:p.id,userId:p.userId,profileRecordId:p._id,actorId:actor.id,actorRole:actor.role,_id:key,version:2,state:'pending',createdAt:new Date()};
  try{await claims.insertOne(proposed);}catch(e){if(e.code!==11000)throw e;}
  claim=await claims.findOne({_id:key});
 }
 if(!claim||claim.actorId!==actor.id||claim.requestedProId!==input.proId||['amount','type','reason','operationId'].some(k=>claim[k]!==input[k]))throw new AdjustmentError('Conflicting operation identifier',409);
 return completeAdjustment(D,claim);
}
export async function reconcileAdjustments(D){
 const now=new Date(),c=D.collection('admin_credit_adjustments');
 const rows=await c.find({state:'pending',$or:[{nextAttemptAt:{$exists:false}},{nextAttemptAt:{$lte:now}}]}).sort({createdAt:1}).limit(25).toArray();
 for(const row of rows){
  try{await completeAdjustment(D,row);}catch{await c.updateOne({_id:row._id,state:'pending'},{$set:{lastError:'reconciliation_required',nextAttemptAt:new Date(now.getTime()+300000)},$inc:{attempts:1}});}
 }
}

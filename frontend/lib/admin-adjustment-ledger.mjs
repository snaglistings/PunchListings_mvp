import {createHash} from 'node:crypto';
export class AdjustmentError extends Error{
 constructor(message,status=409){super(message);this.status=status;}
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
 if(claim.version!==1||claim._id!==keyFor(claim.operationId)||!validId(claim.userId)||!validId(claim.proId)||!validId(claim.actorId)||!['admin','subAdmin'].includes(claim.actorRole))throw Error('Invalid adjustment claim');
 adjustmentInput(claim);
 const claims=D.collection('admin_credit_adjustments'),profiles=D.collection('pro_profiles');
 const q={id:claim.proId,userId:claim.userId},mark='adminAdjustmentGrants.'+claim._id;
 if(claim.state==='rejected')throw new AdjustmentError('Adjustment rejected; review balance');
 if(claim.state!=='completed'){
  // One profile document stores the balance change and its immutable operation marker.
  // A failed conditional debit remains pending, never retries as a new operation.
  const min=Math.max(0,-claim.amount),max=Number.MAX_SAFE_INTEGER-Math.max(0,claim.amount);
  await profiles.updateOne({...q,[mark]:{$exists:false},credits:{$gte:min,$lte:max}},[
   {$set:{[mark]:{amount:claim.amount,before:'$credits',after:{$add:['$credits',claim.amount]}},credits:{$add:['$credits',claim.amount]}}}
  ]);
  const p=await profiles.findOne(q);
  const m=p?.adminAdjustmentGrants?.[claim._id];
  if(!m||m.amount!==claim.amount||!Number.isSafeInteger(m.before)||!Number.isSafeInteger(m.after)||m.after-m.before!==claim.amount)throw new AdjustmentError('Adjustment pending reconciliation; retry the same operation',409);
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
  if(!Number.isSafeInteger(p.credits)||p.credits<0||p.credits+input.amount<0||!Number.isSafeInteger(p.credits+input.amount))throw new AdjustmentError('Insufficient or invalid credit balance',409);
  const proposed={...input,requestedProId:input.proId,proId:p.id,userId:p.userId,actorId:actor.id,actorRole:actor.role,_id:key,version:1,state:'pending',createdAt:new Date()};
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

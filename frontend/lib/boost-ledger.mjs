import {randomUUID} from 'node:crypto';
export const BOOST_COST=10,BOOST_DAYS=7;
async function once(D,name,id,doc,fields){
 const c=D.collection(name);
 try{await c.updateOne({_id:id},{$setOnInsert:doc},{upsert:true});}catch(e){if(e.code!==11000)throw e;}
 const row=await c.findOne({_id:id});
 if(!row||fields.some(k=>row[k]!==doc[k]))throw Error('Boost accounting conflict');
}
export async function completeBoost(D,profile){
 const o=profile.boostAccountingPending;
 if(!o)return;
 if(o.version!==1||typeof o.id!=='string'||o.cost!==BOOST_COST||o.proId!==profile.id||o.userId!==profile.userId||!(o.activatedAt instanceof Date)||!(o.expiresAt instanceof Date)||o.expiresAt-o.activatedAt!==BOOST_DAYS*86400000)throw Error('Invalid boost accounting evidence');
 const ident='boost:'+o.id;
 await once(D,'credits_transactions',ident,{id:ident,proId:o.proId,amount:-o.cost,type:'boost',status:'paid',note:'Profile boost for 7 days',createdAt:o.activatedAt},['proId','amount','type']);
 await once(D,'notifications',ident+':notice',{id:ident+':notice',userId:o.userId,type:'boost',title:'Profile boosted!',body:'Your profile is boosted for seven days.',link:'/pro/dashboard',read:false,createdAt:o.activatedAt},['userId','type']);
 await D.collection('pro_profiles').updateOne({id:o.proId,userId:o.userId,'boostAccountingPending.id':o.id},{$unset:{boostAccountingPending:1}});
}
export async function purchaseBoost(D,profile){
 const q={id:profile.id,userId:profile.userId},profiles=D.collection('pro_profiles');
 let p=await profiles.findOne(q);
 if(!p)return {status:404,error:'pro not found'};
 // A pending marker is proof of a prior atomic deduction, never a new purchase.
 if(p.boostAccountingPending){const order=p.boostOrder;await completeBoost(D,p);p=await profiles.findOne(q);return {status:200,boost:order,balance:p.credits,replayed:true};}
 const now=new Date();
 if(p.boostOrder&&new Date(p.boostOrder.expiresAt)>now)return {status:409,error:'Already have an active boost'};
 if(!Number.isSafeInteger(p.credits)||p.credits<BOOST_COST)return {status:402,error:'Not enough credits'};
 const order={id:randomUUID(),activatedAt:now,expiresAt:new Date(now.getTime()+BOOST_DAYS*86400000),cost:BOOST_COST};
 const pending={...order,version:1,proId:p.id,userId:p.userId};
 const r=await profiles.updateOne({...q,credits:p.credits,boostAccountingPending:{$exists:false},$or:[{boostOrder:null},{'boostOrder.expiresAt':{$lte:now}}]},{$inc:{credits:-BOOST_COST},$set:{boostOrder:order,boostedUntil:order.expiresAt,boostAccountingPending:pending}});
 if(r.modifiedCount!==1)return {status:409,error:'Boost unavailable; refresh your balance'};
 await completeBoost(D,{...p,boostAccountingPending:pending});
 const updated=await profiles.findOne(q);
 return {status:200,boost:order,balance:updated.credits};
}
export async function reconcileBoosts(D){
 const now=new Date();
 const rows=await D.collection('pro_profiles').find({boostAccountingPending:{$exists:true},$or:[{'boostAccountingPending.nextAttemptAt':{$exists:false}},{'boostAccountingPending.nextAttemptAt':{$lte:now}}]}).sort({'boostAccountingPending.activatedAt':1}).limit(25).toArray();
 for(const p of rows){try{await completeBoost(D,p);}catch{await D.collection('pro_profiles').updateOne({id:p.id,userId:p.userId,'boostAccountingPending.id':p.boostAccountingPending?.id},{$set:{'boostAccountingPending.nextAttemptAt':new Date(now.getTime()+300000)},$inc:{'boostAccountingPending.attempts':1}});console.warn('[boost] accounting requires reconciliation');}}
}

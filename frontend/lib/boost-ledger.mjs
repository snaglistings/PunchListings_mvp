import {randomUUID} from 'node:crypto';
export const BOOST_COST=10,BOOST_DAYS=7;
const sameId=(a,b)=>a===b||!!(a&&b&&typeof a==='object'&&typeof b==='object'&&a._bsontype===b._bsontype&&typeof a.equals==='function'&&a.equals(b));
const profileFilter=p=>({_id:p._id,id:p.id,userId:p.userId});
async function uniqueProfile(D,profile){
 if(!profile?._id||typeof profile.id!=='string'||!profile.id.trim()||typeof profile.userId!=='string'||!profile.userId.trim())return null;
 const rows=await D.collection('pro_profiles').find({id:profile.id}).limit(2).toArray();
 return rows.length===1&&rows[0].userId===profile.userId&&sameId(rows[0]._id,profile._id)?rows[0]:null;
}
async function once(D,name,id,doc,fields){
 const c=D.collection(name);
 try{await c.updateOne({_id:id},{$setOnInsert:doc},{upsert:true});}catch(e){if(e.code!==11000)throw e;}
 const row=await c.findOne({_id:id});
 if(!row||fields.some(k=>!sameId(row[k],doc[k])))throw Error('Boost accounting conflict');
}
export async function completeBoost(D,profile){
 const o=profile.boostAccountingPending;
 if(!o)return;
 if(![1,2].includes(o.version)||typeof o.id!=='string'||o.cost!==BOOST_COST||o.proId!==profile.id||o.userId!==profile.userId||!(o.activatedAt instanceof Date)||!(o.expiresAt instanceof Date)||o.expiresAt-o.activatedAt!==BOOST_DAYS*86400000)throw Error('Invalid boost accounting evidence');
 if(!await uniqueProfile(D,profile)||(o.version===2&&!sameId(o.profileDocumentId,profile._id)))throw Error('Boost recipient requires reconciliation');
 const ident='boost:'+o.id;
 const binding=o.version===2?{profileDocumentId:profile._id,userId:o.userId}:{};
 await once(D,'credits_transactions',ident,{id:ident,proId:o.proId,amount:-o.cost,type:'boost',status:'paid',note:'Profile boost for 7 days',createdAt:o.activatedAt,...binding},['proId','amount','type',...(o.version===2?['profileDocumentId','userId']:[])]);
 await once(D,'notifications',ident+':notice',{id:ident+':notice',userId:o.userId,type:'boost',title:'Profile boosted!',body:'Your profile is boosted for seven days.',link:'/pro/dashboard',read:false,createdAt:o.activatedAt},['userId','type']);
 // Clear only this document's exact pending marker after both durable records agree.
 const pendingFilter={...profileFilter(profile),'boostAccountingPending.id':o.id,'boostAccountingPending.version':o.version,...(o.version===2?{'boostAccountingPending.profileDocumentId':profile._id}:{})};
 await D.collection('pro_profiles').updateOne(pendingFilter,{$unset:{boostAccountingPending:1}});
}
export async function purchaseBoost(D,profile){
 const profiles=D.collection('pro_profiles');
 let p=await uniqueProfile(D,profile);
 if(!p)return {status:409,error:'Boost recipient requires reconciliation'};
 const q=profileFilter(p);
 if(p.boostAccountingPending){const order=p.boostOrder;await completeBoost(D,p);p=await profiles.findOne(q);if(!p)throw Error('Boost recipient changed');return {status:200,boost:order,balance:p.credits,replayed:true};}
 const now=new Date();
 if(p.boostOrder&&new Date(p.boostOrder.expiresAt)>now)return {status:409,error:'Already have an active boost'};
 if(!Number.isSafeInteger(p.credits)||p.credits<BOOST_COST)return {status:402,error:'Not enough credits'};
 const order={id:randomUUID(),activatedAt:now,expiresAt:new Date(now.getTime()+BOOST_DAYS*86400000),cost:BOOST_COST};
 const pending={...order,version:2,proId:p.id,userId:p.userId,profileDocumentId:p._id};
 const result=await profiles.updateOne({...q,credits:p.credits,boostAccountingPending:{$exists:false},$or:[{boostOrder:null},{'boostOrder.expiresAt':{$lte:now}}]},{$inc:{credits:-BOOST_COST},$set:{boostOrder:order,boostedUntil:order.expiresAt,boostAccountingPending:pending}});
 if(result.modifiedCount!==1)return {status:409,error:'Boost unavailable; refresh your balance'};
 await completeBoost(D,{...p,boostAccountingPending:pending});
 const updated=await profiles.findOne(q);
 if(!updated)throw Error('Boost recipient changed');
 return {status:200,boost:order,balance:updated.credits};
}
export async function reconcileBoosts(D){
 const now=new Date();
 const rows=await D.collection('pro_profiles').find({boostAccountingPending:{$exists:true},$or:[{'boostAccountingPending.nextAttemptAt':{$exists:false}},{'boostAccountingPending.nextAttemptAt':{$lte:now}}]}).sort({'boostAccountingPending.activatedAt':1}).limit(25).toArray();
 for(const p of rows){try{await completeBoost(D,p);}catch{await D.collection('pro_profiles').updateOne({...profileFilter(p),'boostAccountingPending.id':p.boostAccountingPending?.id},{$set:{'boostAccountingPending.nextAttemptAt':new Date(now.getTime()+300000)},$inc:{'boostAccountingPending.attempts':1}});console.warn('[boost] accounting requires reconciliation');}}
}

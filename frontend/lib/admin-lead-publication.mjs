import {snapshotLeadRecipients} from './lead-email.mjs';
import {validCost,loadCatalog,classifyLead} from './trade-catalog.mjs';
import {assertRuntime} from './build-safety.mjs';
const valid=v=>typeof v==='string'&&v.length>0&&v.length<=255;
const one=async(D,n,q)=>{const a=await D.collection(n).find(q).limit(2).toArray();return a.length===1?a[0]:null;};
export async function publishAdminDraft(D,actor,id,body){
 assertRuntime('Administrator draft publication');
 if(!actor||actor.role!=='client'||!valid(actor.id))return {status:403};
 if(!valid(id)||body?.consent!==true||!Object.hasOwn(body,'expectedUpdatedAt')||!(body.expectedUpdatedAt===null||typeof body.expectedUpdatedAt==='string'))return {status:422};
 const u=await one(D,'users',{id:actor.id}),l=await one(D,'leads',{id});
 if(!l||!u||u.role!=='client'||u.email!==actor.email||l.clientId!==u.id||(u.status!=null&&u.status!=='active'))return {status:404};
 if(l.status!=='draft'||l.pricing?.source!=='administrator-lead'||l.consent===true||!valid(l.createdBy)||!validCost(l.creditCost)||l.pricing.finalCreditCost!==l.creditCost||l.revealedBy?.length||l.leadPurchaseHeldCount>0||!(l.expiresAt instanceof Date)||l.expiresAt<=new Date())return {status:409};
 if(typeof u.email!=='string'||u.verifiedEmail!==true||!u.verifiedEmailAt||u.verifiedEmailDestination!==u.email||l.email!==u.email.trim().toLowerCase())return {status:403};
 if((l.updatedAt?new Date(l.updatedAt).toISOString():null)!==body.expectedUpdatedAt)return {status:409};
 const catalog=await loadCatalog(D);classifyLead(l,catalog);
 const recipients=await snapshotLeadRecipients(D,l),now=new Date();
 const guard={_id:l._id,id:l.id,clientId:u.id,email:l.email,status:'draft',consent:{$ne:true},createdBy:l.createdBy,updatedAt:l.updatedAt??null,creditCost:l.creditCost,'pricing.source':'administrator-lead','pricing.finalCreditCost':l.creditCost,expiresAt:{$gt:now},revealedBy:{$size:0},leadPurchaseHeldCount:{$in:[null,0]}};
 const write=await D.collection('leads').updateOne(guard,{$set:{status:'active',consent:true,verifiedEmail:true,leadPublishedAt:now,leadEmailIntentVersion:1,leadEmailRecipients:recipients,publicationEvidence:{version:1,source:'customer-confirmed-admin-draft',customerId:u.id,customerDocumentId:u._id,confirmedAt:now,verifiedEmailAt:u.verifiedEmailAt,reviewedRevision:l.updatedAt??l.createdAt},updatedAt:now}});
 return write.modifiedCount===1?{status:200}:{status:409};
}

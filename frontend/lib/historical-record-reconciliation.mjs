import {accountRecordBinding,sameAccountRecordId} from './session-record-binding.mjs';
import {createHash} from 'node:crypto';
const id=v=>accountRecordBinding({_id:v});
const validLogical=v=>typeof v==='string'&&v.length>0&&v.length<=255;
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const bounded=async(D,name,query,limit)=>{const rows=await D.collection(name).find(query).limit(limit+1).toArray();if(rows.length>limit)throw Error('Reconciliation limit exceeded');return rows;};
// Read-only snapshot review; no inference of historical ownership by logical ID.
export async function historicalReviewPlan(D,profile){
 if(!id(profile?._id)||!validLogical(profile.id)||!validLogical(profile.userId))throw Error('Invalid profile evidence');
 const peers=await bounded(D,'pro_profiles',{$or:[{id:profile.id},{userId:profile.userId},{id:profile.userId},{userId:profile.id}]},2);
 if(peers.length!==1||!sameAccountRecordId(peers[0]._id,profile._id))throw Error('Ambiguous profile');
 const rows=await bounded(D,'reviews',{proId:profile.id},10000),seen=new Set(),authors=new Set(),findings=[];
 if(!rows.length&&((profile.reviewsCount??0)!==0||(profile.rating??0)!==0))findings.push({reviewRecord:null,reasons:['missing-review-history']});
 let sum=0,count=0;
 for(const r of rows){
  const reasons=[];
  if(!id(r._id)||!validLogical(r.id)||seen.has(r.id))reasons.push('ambiguous-review');
  seen.add(r.id);
  if(r.proId!==profile.id||!sameAccountRecordId(r.proDocumentId,profile._id)||r.proUserId!==profile.userId)reasons.push('unbound-profile');
  if(!Number.isInteger(r.rating)||r.rating<1||r.rating>5)reasons.push('invalid-rating');
  if(r.source==='google')reasons.push('external-provenance-required');
  else{
   if(!validLogical(r.authorId)||authors.has(r.authorId))reasons.push('ambiguous-author');
   authors.add(r.authorId);
   if(!validLogical(r.jobId)||!id(r.jobDocumentId))reasons.push('unbound-job');
   else{
    const jobs=await bounded(D,'jobs',{id:r.jobId},2);
    if(jobs.length!==1||!sameAccountRecordId(jobs[0]._id,r.jobDocumentId)||jobs[0].clientId!==r.authorId||jobs[0].assignedProId!==profile.id||jobs[0].status!=='completed')reasons.push('job-evidence-mismatch');
   }
  }
  if(reasons.length)findings.push({reviewRecord:id(r._id),reasons});else{sum+=r.rating;count++;}
 }
 const snapshot=rows.map(r=>[id(r._id),r.id,r.source??null,id(r.proDocumentId),r.proUserId??null,r.rating,id(r.jobDocumentId),r.jobId??null,r.authorId??null]).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
 return {profileRecord:id(profile._id),profileId:profile.id,sourceFingerprint:hash(snapshot),observedCount:rows.length,qualifiedCount:count,findings,stored:{rating:profile.rating??null,reviewsCount:profile.reviewsCount??null},proposed:findings.length?null:{rating:count?Math.round(sum/count*10)/10:0,reviewsCount:count},status:findings.length?'HOLD':'candidate-summary'};
}
// Report discrepancies instead of treating the union of historical projections
// and join rows as new purchasing/matching authorization.
export async function historicalSkillPlan(D,profile){
 if(!id(profile?._id)||!validLogical(profile.id)||!validLogical(profile.userId))throw Error('Invalid profile evidence');
 const peers=await bounded(D,'pro_profiles',{$or:[{id:profile.id},{userId:profile.userId},{id:profile.userId},{userId:profile.id}]},2);
 if(peers.length!==1||!sameAccountRecordId(peers[0]._id,profile._id))throw Error('Ambiguous profile');
 const rows=await bounded(D,'pro_skills',{proId:profile.id},200),findings=[],seen=new Set();
 if(profile.taxonomyVersion===1)return {profileRecord:id(profile._id),profileId:profile.id,status:'canonical-preserved',findings:[],note:'Canonical qualifications are authoritative; retained legacy joins are historical evidence, not a repair target'};
 const projected=profile.skillIds??[];
 if(!Array.isArray(projected)||projected.some(v=>!validLogical(v))||new Set(projected).size!==projected.length)throw Error('Invalid historical projection');
 for(const r of rows){
  const reasons=[];
  if(!id(r._id)||!validLogical(r.skillId)||seen.has(r.skillId))reasons.push('ambiguous-join');
  seen.add(r.skillId);
  if(r.proId!==profile.id||!sameAccountRecordId(r.profileRecordId,profile._id)||r.profileUserId!==profile.userId)reasons.push('unbound-join');
  if(validLogical(r.skillId)){
   const skills=await bounded(D,'skills',{id:r.skillId},2);
   if(skills.length!==1)reasons.push('catalog-identity-unresolved');
  }
  if(reasons.length)findings.push({joinRecord:id(r._id),reasons});
 }
 const projectionOnly=projected.filter(v=>!seen.has(v)).sort(),joinOnly=[...seen].filter(v=>!projected.includes(v)).sort();
 return {profileRecord:id(profile._id),profileId:profile.id,sourceFingerprint:hash([projected,rows.map(r=>[id(r._id),r.skillId,id(r.profileRecordId),r.profileUserId??null]).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)))]),projectionOnly,joinOnly,findings,status:findings.length||projectionOnly.length||joinOnly.length?'HOLD':'consistent'};
}

import test from 'node:test';
import assert from 'node:assert/strict';
import {historicalReviewPlan,historicalSkillPlan} from '../lib/historical-record-reconciliation.mjs';
const profile={_id:'p-doc',id:'p',userId:'u',rating:3,reviewsCount:9,skillIds:['s']};
const review={_id:'r-doc',id:'r',proId:'p',proDocumentId:'p-doc',proUserId:'u',rating:5,authorId:'c',jobId:'j',jobDocumentId:'j-doc'};
const job={_id:'j-doc',id:'j',clientId:'c',assignedProId:'p',status:'completed'};
const join={_id:'join-doc',proId:'p',skillId:'s',profileRecordId:'p-doc',profileUserId:'u'};
function db({reviews=[review],jobs=[job],joins=[join],profiles=[profile],skills=[{id:'s'}]}={}){
 const rows={reviews,jobs,pro_skills:joins,pro_profiles:profiles,skills};
 const matches=(r,q)=>Object.entries(q).every(([k,v])=>k==='$or'?v.some(x=>matches(r,x)):r[k]===v);
 return {collection:n=>({find:q=>({limit:k=>({toArray:async()=>rows[n].filter(r=>matches(r,q)).slice(0,k)})}),updateOne:()=>assert.fail('read only'),deleteOne:()=>assert.fail('read only'),insertOne:()=>assert.fail('read only')})};
}
test('bound completed job yields proposed summary without changing stored values',async()=>{
 const plan=await historicalReviewPlan(db(),profile);
 assert.deepEqual(plan.proposed,{rating:5,reviewsCount:1});assert.deepEqual(plan.stored,{rating:3,reviewsCount:9});
 assert.equal(plan.status,'candidate-summary');assert.match(plan.sourceFingerprint,/^[a-f0-9]{64}$/);
});
test('historical Google, invalid, duplicate and replacement review evidence holds entire aggregate',async()=>{
 for(const reviews of [[{...review,source:'google'}],[{...review,proDocumentId:undefined}],[{...review,rating:8}],[review,{...review,_id:'other'}],[{...review,jobDocumentId:'replacement'}]]){
  const plan=await historicalReviewPlan(db({reviews}),profile);assert.equal(plan.status,'HOLD');assert.equal(plan.proposed,null);assert.ok(plan.findings.length);
 }
 await assert.rejects(historicalReviewPlan(db({profiles:[profile,{...profile,_id:'other'}]}),profile),/Ambiguous/);
});
test('historical skill planner never silently unions missing or unbound joins',async()=>{
 assert.equal((await historicalSkillPlan(db(),profile)).status,'consistent');
 for(const joins of [[],[{...join,profileRecordId:undefined}],[{...join,skillId:'other'}],[join,{...join,_id:'other'}]]){
  assert.equal((await historicalSkillPlan(db({joins}),profile)).status,'HOLD');
 }
 const missing=await historicalSkillPlan(db({joins:[]}),profile);assert.deepEqual(missing.projectionOnly,['s']);
 const other=await historicalSkillPlan(db({joins:[{...join,skillId:'other'}]}),profile);assert.deepEqual(other.joinOnly,['other']);
});

test('missing review history does not zero a stored summary and canonical skills are not rewritten',async()=>{
 const plan=await historicalReviewPlan(db({reviews:[]}),profile);assert.equal(plan.status,'HOLD');assert.equal(plan.proposed,null);assert.equal(plan.findings[0].reasons[0],'missing-review-history');
 const canonical={...profile,taxonomyVersion:1};
 const skills=await historicalSkillPlan(db({profiles:[canonical],joins:[]}),canonical);
 assert.equal(skills.status,'canonical-preserved');
});

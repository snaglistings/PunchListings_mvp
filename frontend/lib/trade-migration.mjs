import {loadCatalog,legacyQualifications,classifyLead,CatalogError} from './trade-catalog.mjs';
// Read-only inventory. A migration never infers skill-level purchase permission
// from a service slug or changes balances, prices, claims or historical fields.
export async function migrationPlan(D){
 const c=await loadCatalog(D),profiles=[],leads=[],issues=[];
 for await(const p of D.collection('pro_profiles').find({})){
  if(p.taxonomyVersion===1)continue;
  const joins=await D.collection('pro_skills').find({proId:p.id}).toArray();
  const result=legacyQualifications(p,c,joins);
  const duplicate=await D.collection('pro_profiles').findOne({_id:{$ne:p._id},$or:[{id:p.id},{userId:p.userId}]});
  if(duplicate||result.issues.length||!result.qualifications.length){issues.push({kind:'profile',id:p.id,duplicate:!!duplicate,unresolved:result.issues});continue;}
  profiles.push({id:p.id,recordId:p._id,expected:{services:p.services??null,serviceIds:p.serviceIds??null,skillIds:p.skillIds??null,autoMatch:p.autoMatch??null,industryId:p.industryId??null},patch:{taxonomyVersion:1,qualifications:result.qualifications,autoMatch:{...(p.autoMatch??{}),selections:[]},taxonomyLegacy:{services:p.services??null,serviceIds:p.serviceIds??null,skillIds:p.skillIds??null,industryId:p.industryId??null,autoMatch:p.autoMatch??null,joinSkillIds:joins.map(j=>j.skillId)}}});
 }
 for await(const l of D.collection('leads').find({})){
  if(l.tradeId)continue;
  if(await D.collection('leads').findOne({id:l.id,_id:{$ne:l._id}})){issues.push({kind:'lead',id:l.id,reason:'Duplicate lead identity'});continue;}
  try{const cls=classifyLead(l,c,{active:false});leads.push({id:l.id,recordId:l._id,expected:{serviceId:l.serviceId??null,serviceSlug:l.serviceSlug??null},patch:{tradeId:cls.tradeId,requiredSkillIds:cls.requiredSkillIds}})}
  catch(e){if(!(e instanceof CatalogError))throw e;issues.push({kind:'lead',id:l.id,reason:e.message})}
 }
 return {profiles,leads,issues};
}
export async function applyIsolatedMigration(D,plan,env=process.env){
 if(env.CONFIRM_ISOLATED_STAGING!=='true'||!/^policy_staging_[a-zA-Z0-9_]+$/.test(D.databaseName)||env.DB_NAME!==D.databaseName||env.MONGO_URL!=='mongodb://127.0.0.1:42491/'+D.databaseName)throw Error('Migration apply restricted to disposable isolated database');
 if(plan.issues.length)throw Error('Resolve migration findings before applying');
 for(const [name,rows] of [['pro_profiles',plan.profiles],['leads',plan.leads]]){
  for(const row of rows){
   const guard={_id:row.recordId,id:row.id,...row.expected,...(name==='pro_profiles'?{taxonomyVersion:{$ne:1}}:{tradeId:null})};
   const r=await D.collection(name).updateOne(guard,{$set:row.patch});
   if(!r.matchedCount)throw Error('Stale migration record; regenerate inventory');
  }
 }
}

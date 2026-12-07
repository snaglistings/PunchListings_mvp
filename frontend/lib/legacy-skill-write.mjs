import {randomUUID} from 'node:crypto';
import {sameAccountRecordId} from './session-record-binding.mjs';
export async function writeLegacyQualifications(D,session,profile,patch){
 if(!session?.inTransaction?.()||!profile?._id||profile.taxonomyVersion===1)throw Error('Legacy qualification transaction required');
 const profiles=D.collection('pro_profiles'),joins=D.collection('pro_skills');
 const exact={_id:profile._id,id:profile.id,userId:profile.userId};
 const current=await profiles.findOne(exact,{session});
 if(!current||!sameAccountRecordId(current._id,profile._id)||current.taxonomyVersion===1)throw Error('Profile changed');
 const revision={...exact,taxonomyVersion:profile.taxonomyVersion??null,updatedAt:profile.updatedAt??null};
 if(Object.hasOwn(patch,'skillIds')){
  if(!Array.isArray(patch.skillIds)||patch.skillIds.length>100||new Set(patch.skillIds).size!==patch.skillIds.length||patch.skillIds.some(s=>typeof s!=='string'||!s.trim()||s.length>255))throw Error('Invalid skill identifiers');
  const old=await joins.find({proId:profile.id},{session}).limit(201).toArray();
  if(old.length>200||old.some(r=>r._id==null||r.proId!==profile.id||typeof r.skillId!=='string'))throw Error('Historical skills require reconciliation');
  // Archive every original join in a durable transaction journal, including
  // metadata; never infer its historical provenance from a logical alias.
  const journal={_id:randomUUID(),profileId:profile.id,profileRecordId:profile._id,userId:profile.userId,priorSkillIds:current.skillIds??null,priorIndustryId:current.industryId??null,priorJoins:old,requestedSkillIds:patch.skillIds,createdAt:new Date()};
  await D.collection('legacy_skill_write_history').insertOne(journal,{session});
  const saved=await profiles.updateOne(revision,{$set:patch},{session});
  if(saved.matchedCount!==1)throw Error('Profile changed');
  for(const row of old){
   const removed=await joins.deleteOne({_id:row._id,proId:profile.id,skillId:row.skillId},{session});
   if(removed.deletedCount!==1)throw Error('Legacy join changed');
  }
  if(patch.skillIds.length)await joins.insertMany(patch.skillIds.map(skillId=>({id:randomUUID(),proId:profile.id,skillId,profileRecordId:profile._id,profileUserId:profile.userId,createdAt:new Date()})),{session});
 }else{
  const saved=await profiles.updateOne(revision,{$set:patch},{session});
  if(saved.matchedCount!==1)throw Error('Profile changed');
 }
}

// Migration writers may change taxonomy/location only, not identity or financial evidence.
const editable=new Set(['industryId','skillIds','services','serviceIds','updatedAt','location','autoMatch.services']);
export async function updateMigratedProfile(D,profile,patch,{unsetLegacySkills=false}={}){
 if(!profile?._id||typeof profile.id!=='string'||!profile.id.trim()||typeof profile.userId!=='string'||!profile.userId.trim())throw Error('Profile migration identity requires review');
 if(!Object.keys(patch).length||Object.keys(patch).some(k=>!editable.has(k)))throw Error('Forbidden profile migration field');
 const col=D.collection('pro_profiles');
 if(await col.findOne({_id:{$ne:profile._id},$or:[{id:profile.id},{userId:profile.userId}]},{projection:{_id:1}}))throw Error('Ambiguous profile migration identity');
 const filter={_id:profile._id,id:profile.id,userId:profile.userId,updatedAt:profile.updatedAt??null};
 if(unsetLegacySkills){
  filter['autoMatch.skills']=profile.autoMatch?.skills??null;
  filter['autoMatch.services']=profile.autoMatch?.services??null;
 }
 if(Object.hasOwn(patch,'location'))Object.assign(filter,{lat:profile.lat,lng:profile.lng,'location.coordinates':{$exists:false}});
 const result=await col.updateOne(filter,{$set:patch,...(unsetLegacySkills?{$unset:{'autoMatch.skills':1}}:{})});
 if(!result.matchedCount)throw Error('Profile changed during migration; retry after review');
}

import {createHash} from 'node:crypto';

export function ownsClientKey(actor,key){
 return !!actor && actor.role==='client' && typeof actor.id==='string' && !!actor.id.trim() &&
  typeof key==='string' && key===actor.id;
}
export async function clientRecord(D,actor,key,{create=false}={}){
 if(!ownsClientKey(actor,key))return {status:403};
 const col=D.collection('client_profiles'),userId=actor.id;
 let profile=await col.findOne({userId});
 if(!profile&&create){
  const id='client-profile:'+userId;
  await col.updateOne({_id:id,userId},{$setOnInsert:{id,userId,favorites:[],moodboard:[],createdAt:new Date()}},{upsert:true});
  profile=await col.findOne({userId});
 }
 if(!profile)return {status:404};
 if(!profile._id || await col.findOne({userId,_id:{$ne:profile._id}}))return {status:409};
 return {status:200,profile};
}
export const clientRecordFilter=profile=>({_id:profile._id,userId:profile.userId});
export function moodboardItems(profile){
 const raw=profile.moodboard??[];
 if(!Array.isArray(raw))throw Error('Invalid moodboard');
 return raw.map((item,index)=>{
  const row=typeof item==='string'?{url:item}:item;
  if(!row||typeof row!=='object'||Array.isArray(row))throw Error('Invalid moodboard item');
  // Legacy URL-only entries need a stable identifier for the same snapshot.
  const id=typeof row.id==='string'&&row.id?row.id:'legacy-'+createHash('sha256').update(JSON.stringify([profile.userId,index,item])).digest('hex');
  return {id,url:row.url||'',title:row.title||'',note:row.note||'',industry:row.industry||'general',createdAt:row.createdAt||null};
 });
}
export const moodboardFilter=profile=>({...clientRecordFilter(profile),moodboard:Object.hasOwn(profile,'moodboard')?{$eq:profile.moodboard}:{$exists:false}});
export function favoriteView(p){
 // Preserve fields used by the saved-professional cards; never return the full profile.
 const out={id:p.id,businessName:p.businessName,avatarUrl:p.avatarUrl,rating:p.rating,reviewsCount:p.reviewsCount??p.reviewCount??0,
  badges:Array.isArray(p.badges)?p.badges.filter(b=>typeof b==='string').slice(0,20):[]};
 return out;
}

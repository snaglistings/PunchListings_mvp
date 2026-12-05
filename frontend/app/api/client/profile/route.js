import {db,json} from '@/lib/api-helpers';
import {getUserFromRequest} from '@/lib/jwt';
import {profilePatch,clientProfileView} from '@/lib/client-profile.mjs';

export async function GET(req){
 try{
  const D=await db(),actor=await getUserFromRequest(req,D);
  if(!actor)return json({error:'Sign in to manage your profile'},401);
  if(actor.role!=='client')return json({error:'Homeowner account required'},403);
  const profile=await D.collection('client_profiles').findOne({userId:actor.id});
  return json({profile:clientProfileView(actor,profile)});
 }catch{return json({error:'Could not load profile'},500);}
}
export async function PUT(req){
 try{
  const D=await db(),actor=await getUserFromRequest(req,D);
  if(!actor)return json({error:'Sign in to manage your profile'},401);
  if(actor.role!=='client')return json({error:'Homeowner account required'},403);
  let patch;
  try{patch=profilePatch(await req.json());}catch(e){return json({error:e.message},400);}
  const profiles=D.collection('client_profiles'),users=D.collection('users');
  const existing=await profiles.findOne({userId:actor.id});
  const current=clientProfileView(actor,existing),merged={...current,...patch};
  const name=[merged.firstName,merged.lastName].filter(Boolean).join(' ');
  if(!name)return json({error:'Enter your name'},400);
  const now=new Date();
  if(existing){
   const changed=await profiles.updateOne({userId:actor.id,id:existing.id},{$set:{...patch,updatedAt:now}});
   if(!changed.matchedCount)return json({error:'Profile changed; reload and retry'},409);
  }else{
   // Deterministic id allows legacy accounts without a profile to recover.
   await profiles.updateOne({_id:'client-profile:'+actor.id},{$set:{...patch,updatedAt:now},$setOnInsert:{id:'client-profile:'+actor.id,userId:actor.id,createdAt:now}}, {upsert:true});
  }
  if('firstName'in patch||'lastName'in patch){
   const updated=await users.updateOne({id:actor.id,role:'client'},{$set:{name,firstName:merged.firstName,lastName:merged.lastName}});
   if(!updated.matchedCount)return json({error:'Account changed; sign in again'},409);
  }
  const profile=await profiles.findOne({userId:actor.id});
  const user=await users.findOne({id:actor.id,role:'client'});
  if(!user)return json({error:'Account no longer available'},401);
  return json({ok:true,profile:clientProfileView(user,profile),user:{id:user.id,role:user.role,name:user.name,email:user.email,phone:user.phone||'',verifiedEmail:user.verifiedEmail===true,verifiedPhone:user.verifiedPhone===true}});
 }catch{return json({error:'Could not save profile. Reload before retrying.'},500);}
}

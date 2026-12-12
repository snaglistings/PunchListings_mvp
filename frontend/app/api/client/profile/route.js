import {db,json} from '@/lib/api-helpers';
import {getUserFromRequest} from '@/lib/jwt';
import {profilePatch,clientProfileView} from '@/lib/client-profile.mjs';

async function uniqueAccount(D,actor){
 const users=D.collection('users'),user=await users.findOne({id:actor.id});
 if(!user?._id||user.role!=='client'||(user.status!=null&&user.status!=='active')||
    (user.tokenVersion||0)!==(actor.tokenVersion||0)||
    await users.findOne({id:actor.id,_id:{$ne:user._id}},{projection:{_id:1}}))return null;
 return user;
}
async function currentProfile(D,id){
 const col=D.collection('client_profiles'),profile=await col.findOne({userId:id});
 if(!profile)return {profile:null};
 if(!profile._id||typeof profile.id!=='string'||!profile.id.trim()||
    await col.findOne({$or:[{userId:id},{id:profile.id}],_id:{$ne:profile._id}},{projection:{_id:1}}))
   return {conflict:true};
 return {profile};
}
const identity=p=>({_id:p._id,id:p.id,userId:p.userId});
export async function GET(req){
 try{
  const D=await db(),actor=await getUserFromRequest(req,D);
  if(!actor)return json({error:'Sign in to manage your profile'},401);
  if(actor.role!=='client')return json({error:'Homeowner account required'},403);
  const user=await uniqueAccount(D,actor),{profile,conflict}=await currentProfile(D,actor.id);
  if(!user||conflict)return json({error:'Account or profile identity requires reconciliation'},409);
  return json({profile:clientProfileView(user,profile)});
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
  const user=await uniqueAccount(D,actor),{profile:existing,conflict}=await currentProfile(D,actor.id);
  if(!user||conflict)return json({error:'Account or profile identity requires reconciliation'},409);
  const current=clientProfileView(user,existing),merged={...current,...patch};
  const name=[merged.firstName,merged.lastName].filter(Boolean).join(' ');
  if(!name)return json({error:'Enter your name'},400);
  const profileWritePatch=('firstName'in patch||'lastName'in patch)
   ?{...patch,firstName:merged.firstName,lastName:merged.lastName}
   :patch;
  const now=new Date();
  let expected;
  if(existing){
   expected=identity(existing);
   const changed=await profiles.updateOne({...expected,updatedAt:existing.updatedAt??null},{$set:{...profileWritePatch,updatedAt:now}});
   if(!changed.matchedCount)return json({error:'Profile changed; reload and retry'},409);
  }else{
   const id='client-profile:'+actor.id;
   expected={_id:id,id,userId:actor.id};
   // Insert only; never overwrite a pre-existing deterministic ID belonging to another account.
   if(await profiles.findOne({$or:[{_id:id},{id},{userId:actor.id}]}))return json({error:'Profile identity changed; reload'},409);
   try{await profiles.insertOne({...expected,...profileWritePatch,createdAt:now,updatedAt:now});}
   catch(e){if(e.code===11000)return json({error:'Profile changed; reload and retry'},409);throw e;}
  }
  const verified=await currentProfile(D,actor.id);
  if(verified.conflict||!verified.profile||String(verified.profile._id)!==String(expected._id))return json({error:'Profile identity changed; reload'},409);
  const accountFilter={_id:user._id,id:user.id,role:'client',tokenVersion:user.tokenVersion??null,status:user.status??null};
  if('firstName'in patch||'lastName'in patch){
   const updated=await users.updateOne(accountFilter,{$set:{name,firstName:merged.firstName,lastName:merged.lastName}});
   if(!updated.matchedCount)return json({error:'Account changed; sign in again'},409);
  }
  const profile=await profiles.findOne(expected);
  const fresh=await users.findOne(accountFilter);
  if(!fresh||!profile)return json({error:'Account or profile changed; reload'},409);
  return json({ok:true,profile:clientProfileView(fresh,profile),user:{id:fresh.id,role:fresh.role,name:fresh.name,email:fresh.email,phone:fresh.phone||'',verifiedEmail:fresh.verifiedEmail===true,verifiedPhone:fresh.verifiedPhone===true}});
 }catch{return json({error:'Could not save profile. Reload before retrying.'},500);}
}

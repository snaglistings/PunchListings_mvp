import { db, json } from '@/lib/api-helpers';
import { getUserFromRequest } from '@/lib/jwt';
import {clientRecord,clientRecordFilter,favoriteView} from '@/lib/client-private-records.mjs';

export async function GET(req){
 try{
  const userId=new URL(req.url).searchParams.get('userId');
  if(!userId)return json({error:'userId required'},400);
  const D=await db(),actor=await getUserFromRequest(req,D);
  const {status,profile}=await clientRecord(D,actor,userId);
  if(status===404)return json([]);
  if(status!==200)return json({error:'Favorites unavailable'},status);
  const ids=Array.isArray(profile.favorites)?profile.favorites.filter(x=>typeof x==='string'):[];
  if(!ids.length)return json([]);
  const pros=await D.collection('pro_profiles').find({id:{$in:ids}}).toArray();
  return json(pros.map(favoriteView));
 }catch{return json({error:'Favorites unavailable'},500);}
}
export async function POST(req){
 try{
  const {userId,proId}=await req.json();
  if(typeof userId!=='string'||!userId||typeof proId!=='string'||!proId)return json({error:'userId and proId required'},400);
  const D=await db(),actor=await getUserFromRequest(req,D);
  const {status,profile}=await clientRecord(D,actor,userId,{create:true});
  if(status!==200)return json({error:'Favorites unavailable'},status);
  const changed=await D.collection('client_profiles').updateOne(clientRecordFilter(profile),{$addToSet:{favorites:proId}});
  if(!changed.matchedCount)return json({error:'Profile changed; reload'},409);
  return json({ok:true});
 }catch{return json({error:'Favorites unavailable'},500);}
}

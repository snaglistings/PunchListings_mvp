import {db,json} from '@/lib/api-helpers';
import {getUserFromRequest} from '@/lib/jwt';
import {clientRecord,moodboardItems,moodboardFilter} from '@/lib/client-private-records.mjs';
import {v4 as uuidv4} from 'uuid';
export async function GET(req){
 try{
  const userId=new URL(req.url).searchParams.get('userId');
  if(!userId)return json({error:'userId required'},400);
  const D=await db(),actor=await getUserFromRequest(req,D);
  const {status,profile}=await clientRecord(D,actor,userId);
  if(status===404)return json([]);
  if(status!==200)return json({error:'Moodboard unavailable'},status);
  return json(moodboardItems(profile));
 }catch{return json({error:'Moodboard unavailable'},500);}
}
export async function POST(req){
 try{
  const {userId,url,title,note,industry}=await req.json();
  if(typeof userId!=='string'||!userId||typeof url!=='string'||!url.trim())return json({error:'userId and url required'},400);
  const D=await db(),actor=await getUserFromRequest(req,D);
  const {status,profile}=await clientRecord(D,actor,userId,{create:true});
  if(status!==200)return json({error:'Moodboard unavailable'},status);
  const item={id:uuidv4(),url:url.trim(),title:String(title||'').slice(0,80),note:String(note||'').slice(0,400),industry:String(industry||'general').slice(0,40),createdAt:new Date().toISOString()};
  const items=moodboardItems(profile);
  if(items.some(x=>x.id===item.id))return json({error:'Duplicate item identifier'},409);
  const changed=await D.collection('client_profiles').updateOne(moodboardFilter(profile),{$set:{moodboard:[item,...items]}});
  if(!changed.matchedCount)return json({error:'Moodboard changed; reload'},409);
  return json(item,201);
 }catch{return json({error:'Moodboard unavailable'},500);}
}

import {db,json} from '@/lib/api-helpers';
import {getUserFromRequest} from '@/lib/jwt';
import {clientRecord,moodboardItems,moodboardFilter} from '@/lib/client-private-records.mjs';
async function mutate(req,params,remove){
 try{
  const {itemId}=await params,userId=new URL(req.url).searchParams.get('userId');
  if(!userId||typeof itemId!=='string'||!itemId)return json({error:'Invalid request'},400);
  const D=await db(),actor=await getUserFromRequest(req,D);
  const {status,profile}=await clientRecord(D,actor,userId);
  if(status!==200)return json({error:'Moodboard unavailable'},status);
  const items=moodboardItems(profile);
  const matches=items.filter(i=>i.id===itemId);
  if(!matches.length)return json({error:'item not found'},404);
  if(matches.length!==1)return json({error:'Ambiguous item identifier'},409);
  const item=matches[0];
  if(!remove){
   const body=await req.json();
   for(const k of ['url','title','note','industry'])if(body[k]!==undefined)item[k]=String(body[k]).slice(0,k==='note'?400:200);
  }
  const changed=await D.collection('client_profiles').updateOne(moodboardFilter(profile),{$set:{moodboard:remove?items.filter(i=>i.id!==itemId):items}});
  if(!changed.matchedCount)return json({error:'Moodboard changed; reload'},409);
  return json(remove?{ok:true}:item);
 }catch{return json({error:'Moodboard unavailable'},500);}
}
export async function PATCH(req,{params}){return mutate(req,params,false);}
export async function DELETE(req,{params}){return mutate(req,params,true);}

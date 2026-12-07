import {db,json} from '@/lib/api-helpers';
import {getUserFromRequest} from '@/lib/jwt';
import {saveSubscription,deleteSubscription} from '@/lib/push-server';
export async function POST(req){
 try{
  const D=await db(),actor=await getUserFromRequest(req,D);if(!actor)return json({error:'unauthorized'},401);
  const b=await req.json().catch(()=>null);if(!b||typeof b!=='object'||Array.isArray(b))return json({error:'Invalid subscription'},400);
  if(b.userId!==undefined&&b.userId!==actor.id)return json({error:'forbidden'},403);
  if(b.endpoint!=null&&(typeof b.endpoint!=='string'||b.endpoint.length>2048||!b.endpoint.trim()))return json({error:'Invalid endpoint'},400);
  if(b.keys!=null&&(!b.keys||typeof b.keys!=='object'||Array.isArray(b.keys)||Object.entries(b.keys).some(([k,v])=>!['p256dh','auth'].includes(k)||typeof v!=='string'||v.length>1024)))return json({error:'Invalid keys'},400);
  const result=await saveSubscription({userId:actor.id,endpoint:b.endpoint,keys:b.keys,ua:typeof b.ua==='string'?b.ua.slice(0,500):(req.headers.get('user-agent')||'').slice(0,500)});
  return json({ok:true,...result});
 }catch{return json({error:'Subscription could not be saved'},500);}
}
export async function DELETE(req){
 try{
  const D=await db(),actor=await getUserFromRequest(req,D);if(!actor)return json({error:'unauthorized'},401);
  const q=new URL(req.url).searchParams,id=q.get('userId'),endpoint=q.get('endpoint');
  if(id!==null&&id!==actor.id)return json({error:'forbidden'},403);
  if(endpoint!==null&&(!endpoint.trim()||endpoint.length>2048))return json({error:'Invalid endpoint'},400);
  return json({ok:true,...await deleteSubscription({userId:actor.id,endpoint})});
 }catch{return json({error:'Subscription could not be removed'},500);}
}

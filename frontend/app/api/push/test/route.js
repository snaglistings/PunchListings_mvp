import {db,json} from '@/lib/api-helpers';
import {getUserFromRequest} from '@/lib/jwt';
import {getQueue} from '@/lib/queue';
export async function POST(req){
 try{
  const D=await db(),actor=await getUserFromRequest(req,D);if(!actor)return json({error:'unauthorized'},401);
  const b=await req.json().catch(()=>null);if(!b||typeof b!=='object'||Array.isArray(b))return json({error:'Invalid push request'},400);
  if(b.userId!==undefined&&b.userId!==actor.id)return json({error:'forbidden'},403);
  if((b.title!=null&&(typeof b.title!=='string'||b.title.length>120))||(b.body!=null&&(typeof b.body!=='string'||b.body.length>500)))return json({error:'Invalid push text'},400);
  const url=b.url??'/notifications';if(typeof url!=='string'||!url.startsWith('/')||url.startsWith('//')||url.includes('\\')||/[\r\n]/.test(url)||url.length>500)return json({error:'Invalid local notification link'},400);
  const job=await getQueue('push:dispatch').add({userId:actor.id,title:b.title||'Test push',body:b.body||'This is a mock push notification.',url});
  return json({ok:true,jobId:job.id,provider:'mock'});
 }catch{return json({error:'Test push unavailable'},500);}
}

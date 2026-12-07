import {db,json} from '@/lib/api-helpers';
import {getUserFromRequest} from '@/lib/jwt';
import {uniqueForumPost,forumPostFilter} from '@/lib/forum-security.mjs';
export async function POST(req,{params}){
 try{
  const D=await db(),actor=await getUserFromRequest(req,D);if(!actor)return json({error:'unauthorized'},401);
  const {id}=await params,b=await req.json().catch(()=>null);if(!b||typeof b!=='object'||Array.isArray(b)||b.reason!=null&&typeof b.reason!=='string')return json({error:'Invalid report'},400);
  if(b.userId!==undefined&&b.userId!==actor.id)return json({error:'forbidden'},403);
  const p=await uniqueForumPost(D,id);if(!p)return json({error:'not found'},404);
  if(p.reports!=null&&!Array.isArray(p.reports))return json({error:'Post requires review'},409);
  const reports=p.reports||[];
  if(reports.some(r=>r?.userId===actor.id))return json({ok:true,alreadyReported:true,reportCount:reports.length});
  const next=[...reports,{userId:actor.id,reason:(b.reason||'').slice(0,500),at:new Date()}];
  const saved=await D.collection('forum_posts').updateOne({...forumPostFilter(p),isRemoved:{$ne:true},reports:p.reports??null},{$set:{isReported:true,reports:next,reportCount:next.length,updatedAt:new Date()}});
  if(!saved.matchedCount){const current=await uniqueForumPost(D,id);if(current?.reports?.some(r=>r?.userId===actor.id))return json({ok:true,alreadyReported:true,reportCount:current.reports.length});return json({error:'Post changed; reload'},409);}
  return json({ok:true,reportCount:next.length});
 }catch{return json({error:'Report operation failed'},500);}
}

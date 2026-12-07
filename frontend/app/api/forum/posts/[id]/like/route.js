import {db,json} from '@/lib/api-helpers';
import {getUserFromRequest} from '@/lib/jwt';
import {uniqueForumPost,forumPostFilter} from '@/lib/forum-security.mjs';
export async function POST(req,{params}){
 try{
  const D=await db(),actor=await getUserFromRequest(req,D);if(!actor)return json({error:'unauthorized'},401);
  const {id}=await params,b=await req.json().catch(()=>null);if(!b||typeof b!=='object'||Array.isArray(b))return json({error:'Invalid request'},400);
  if(b.userId!==undefined&&b.userId!==actor.id)return json({error:'forbidden'},403);
  const p=await uniqueForumPost(D,id);if(!p)return json({error:'not found'},404);
  if(p.likes!=null&&!Array.isArray(p.likes))return json({error:'Post requires review'},409);
  const likes=p.likes||[],liked=likes.includes(actor.id);
  const saved=await D.collection('forum_posts').updateOne({...forumPostFilter(p),isRemoved:{$ne:true},likes:p.likes??null},{$set:{likes:liked?likes.filter(x=>x!==actor.id):[...likes,actor.id]}});
  if(!saved.matchedCount)return json({error:'Post changed; reload'},409);
  return json({ok:true,liked:!liked});
 }catch{return json({error:'Like operation failed'},500);}
}

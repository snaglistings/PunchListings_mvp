import {db,json,stripPwd} from '@/lib/api-helpers';
import {getUserFromRequest} from '@/lib/jwt';
import {uniqueForumPost,commitForumComment,forumCommentView} from '@/lib/forum-security.mjs';
import {v4 as uuidv4} from 'uuid';
export async function POST(req,{params}){
 try{
  const D=await db(),actor=await getUserFromRequest(req,D);if(!actor)return json({error:'unauthorized'},401);
  const {id}=await params,b=await req.json().catch(()=>null);
  if(!b||typeof b!=='object'||Array.isArray(b)||typeof b.text!=='string'||!b.text.trim()||b.text.length>10000)return json({error:'Valid comment required'},400);
  if(b.authorId!==undefined&&b.authorId!==actor.id)return json({error:'forbidden'},403);
  const post=await uniqueForumPost(D,id);if(!post)return json({error:'not found'},404);
  if(b.requestId!==undefined&&(typeof b.requestId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(b.requestId)))return json({error:'Invalid comment request ID'},400);
  const comment=await commitForumComment(D,post,actor,b.text.trim(),b.requestId||uuidv4());
  const current=await uniqueForumPost(D,id);
  if(!current||String(current._id)!==String(post._id))return json({error:'Post no longer available'},409);
  return json({ok:true,comment:forumCommentView(comment)});
 }catch{return json({error:'Comment operation failed'},500);}
}

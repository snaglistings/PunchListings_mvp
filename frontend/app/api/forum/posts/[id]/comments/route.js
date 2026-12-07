import {db,json,stripPwd} from '@/lib/api-helpers';
import {getUserFromRequest} from '@/lib/jwt';
import {uniqueForumPost,forumPostFilter} from '@/lib/forum-security.mjs';
import {v4 as uuidv4} from 'uuid';
export async function POST(req,{params}){
 try{
  const D=await db(),actor=await getUserFromRequest(req,D);if(!actor)return json({error:'unauthorized'},401);
  const {id}=await params,b=await req.json().catch(()=>null);
  if(!b||typeof b!=='object'||Array.isArray(b)||typeof b.text!=='string'||!b.text.trim()||b.text.length>10000)return json({error:'Valid comment required'},400);
  if(b.authorId!==undefined&&b.authorId!==actor.id)return json({error:'forbidden'},403);
  const post=await uniqueForumPost(D,id);if(!post)return json({error:'not found'},404);
  const comment={id:uuidv4(),postId:post.id,authorId:actor.id,authorName:actor.name||'Anonymous',text:b.text.trim(),likes:[],createdAt:new Date()};
  await D.collection('forum_comments').insertOne(comment);
  const saved=await D.collection('forum_posts').updateOne({...forumPostFilter(post),isRemoved:{$ne:true}},{$inc:{commentCount:1}});
  if(!saved.matchedCount)return json({error:'Post changed; comment requires reconciliation'},409);
  return json({ok:true,comment:stripPwd(comment)});
 }catch{return json({error:'Comment operation failed'},500);}
}

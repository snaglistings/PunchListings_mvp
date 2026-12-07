import {createHash} from 'node:crypto';
export async function uniqueForumPost(D,id,includeRemoved=false){
 if(typeof id!=='string'||!id.trim()||id.length>255)return null;
 const c=D.collection('forum_posts'),p=await c.findOne({id});
 if(!p?._id||await c.findOne({id,_id:{$ne:p._id}},{projection:{_id:1}})||p.deletedAt!=null||(!includeRemoved&&p.isRemoved===true))return null;
 return p;
}
export const forumPostFilter=p=>({_id:p._id,id:p.id});
export function forumPostView(p,moderator){
 const {reports,removedBy,removeReason,forumRecordVersion,forumAuditPending,deletedAt,...rest}=p;
 return {...rest,...(moderator?{reports,removedBy,removeReason}:{}),likeCount:Array.isArray(p.likes)?p.likes.length:0,reportCount:Array.isArray(reports)?reports.length:0};
}

const same=(a,b)=>a!=null&&b!=null&&(a===b||typeof a.equals==='function'&&a.equals(b));
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
export function forumCommentsFilter(post){
 const bound={postId:post.id,postDocumentId:post._id};
 // Legacy rows are readable only with a legacy post, not a newly created identity.
 return post.forumRecordVersion===1?bound:{postId:post.id,$or:[{postDocumentId:post._id},{postDocumentId:{$exists:false}}]};
}
export function forumCommentView(c){
 const {_id,postDocumentId,requestDigest,...view}=c;return view;
}
export async function commitForumComment(D,post,actor,text,requestKey){
 const id=requestKey?'forum-'+hash([String(post._id),post.id,actor.id,requestKey]):null;
 const comment={id:id||requestKey,postId:post.id,postDocumentId:post._id,authorId:actor.id,authorName:actor.name||'Anonymous',text,likes:[],createdAt:new Date()};
 // Caller always supplies a request key (legacy callers receive a fresh one).
 if(!id)throw Error('Missing comment request identity');
 comment._id=id;comment.requestDigest=hash([actor.id,text]);
 const c=D.collection('forum_comments');
 try{await c.insertOne(comment);}catch(e){
  if(e.code!==11000)throw e;
  const prior=await c.findOne({_id:id});
  if(!prior||prior.authorId!==actor.id||prior.postId!==post.id||!same(prior.postDocumentId,post._id)||prior.requestDigest!==comment.requestDigest)throw Error('Comment request conflict');
  return prior;
 }
 return comment;
}
export async function forumPostCounts(D,posts){
 // Batch the indexed comment-count queries; never expose stale stored counters.
 const out=[];
 for(let i=0;i<posts.length;i+=16){
  const chunk=posts.slice(i,i+16);
  out.push(...await Promise.all(chunk.map(async p=>({...p,commentCount:await D.collection('forum_comments').countDocuments(forumCommentsFilter(p))}))));
 }
 return out;
}
export async function flushForumAudit(D,post){
 const c=D.collection('audit_logs'),posts=D.collection('forum_posts');
 let count=0;
 for(const event of post.forumAuditPending||[]){
  if(typeof event?.id!=='string'||event.target?.id!==post.id||event.target?.type!=='forum_post'||!same(event.postDocumentId,post._id))throw Error('Invalid forum audit binding');
  try{await c.updateOne({_id:event.id},{$setOnInsert:event},{upsert:true});}catch(e){if(e.code!==11000)throw e;}
  const saved=await c.findOne({_id:event.id});
  if(!saved||saved.id!==event.id||saved.actorId!==event.actorId||saved.action!==event.action||!same(saved.postDocumentId,post._id))throw Error('Forum audit conflict');
  const ack=await posts.updateOne({...forumPostFilter(post)},{$pull:{forumAuditPending:{id:event.id}}});
  if(ack.matchedCount!==1)throw Error('Forum audit acknowledgement conflict');
  count++;
 }
 return count;
}
export async function recoverForumAudit(D,limit=20){
 if(!Number.isSafeInteger(limit)||limit<1||limit>50)throw Error('Invalid recovery limit');
 const rows=await D.collection('forum_posts').find({'forumAuditPending.0':{$exists:true}}).sort({_id:1}).limit(limit).toArray();
 let recorded=0,failed=0;
 for(const p of rows){try{recorded+=await flushForumAudit(D,p);}catch{failed++;}}
 return {scanned:rows.length,recorded,failed};
}

export async function uniqueForumPost(D,id,includeRemoved=false){
 if(typeof id!=='string'||!id.trim()||id.length>255)return null;
 const c=D.collection('forum_posts'),p=await c.findOne({id});
 if(!p?._id||await c.findOne({id,_id:{$ne:p._id}},{projection:{_id:1}})||(!includeRemoved&&p.isRemoved===true))return null;
 return p;
}
export const forumPostFilter=p=>({_id:p._id,id:p.id});
export function forumPostView(p,moderator){
 const {reports,removedBy,removeReason,...rest}=p;
 return {...rest,...(moderator?{reports,removedBy,removeReason}:{}),likeCount:Array.isArray(p.likes)?p.likes.length:0,reportCount:Array.isArray(reports)?reports.length:0};
}

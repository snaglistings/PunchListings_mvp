import assert from 'node:assert/strict';
import {MongoClient} from 'mongodb';
import {commitForumComment,forumCommentsFilter,forumPostCounts,uniqueForumPost,flushForumAudit,recoverForumAudit} from '../lib/forum-security.mjs';
const name=process.env.DB_NAME,uri=process.env.MONGO_URL;
assert.equal(process.env.CONFIRM_ISOLATED_STAGING,'true');assert.match(name??'',/^policy_staging_[A-Za-z0-9_]+$/);assert.equal(uri,'mongodb://127.0.0.1:42491/'+name);
const client=new MongoClient(uri);await client.connect();const D=client.db(name+'_forum_recovery');
try{
 const post={_id:'post-doc',id:'post',forumRecordVersion:1,commentCount:99},actor={id:'u',name:'U'};
 await D.collection('forum_posts').insertOne(post);
 await D.collection('forum_comments').insertOne({_id:'historical',id:'historical',postId:'post',text:'legacy'});
 const rows=await Promise.all(Array.from({length:10},()=>commitForumComment(D,post,actor,'hello','request-1')));
 assert.equal(new Set(rows.map(r=>r.id)).size,1);assert.equal(await D.collection('forum_comments').countDocuments(forumCommentsFilter(post)),1);
 await assert.rejects(commitForumComment(D,post,actor,'changed','request-1'),/conflict/);
 assert.equal((await forumPostCounts(D,[post]))[0].commentCount,1);
 const event={id:'audit-1',actorId:'staff',actorRole:'admin',action:'forum.post.delete',target:{id:post.id,type:'forum_post'},postDocumentId:post._id,at:new Date()};
 await D.collection('forum_posts').updateOne({_id:post._id},{$set:{deletedAt:new Date(),isRemoved:true,forumAuditPending:[event]}});
 assert.equal(await uniqueForumPost(D,'post',true),null);
 const saved=await D.collection('forum_posts').findOne({_id:post._id});
 const interrupted={collection:n=>n==='forum_posts'?{updateOne:async()=>{throw Error('interrupted');}}:D.collection(n)};
 await assert.rejects(flushForumAudit(interrupted,saved));assert.equal(await D.collection('audit_logs').countDocuments({}),1);
 await Promise.all(Array.from({length:6},()=>recoverForumAudit(D)));
 assert.equal(await D.collection('audit_logs').countDocuments({}),1);assert.deepEqual((await D.collection('forum_posts').findOne({_id:post._id})).forumAuditPending,[]);
 assert.equal(await D.collection('forum_comments').countDocuments({}),2);assert.equal(await uniqueForumPost(D,'post',true),null);
 console.log('PASS forum retry, exact bound comments, authoritative count, permanent tombstone and interrupted audit recovery');
}finally{try{await D.dropDatabase();}finally{await client.close();}}

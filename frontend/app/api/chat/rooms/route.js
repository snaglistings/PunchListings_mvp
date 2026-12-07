import {db,json,stripPwd} from '@/lib/api-helpers';
import {v4 as uuidv4} from 'uuid';
import {getUserFromRequest} from '@/lib/jwt';
import {publicProfile,uniqueProfile} from '@/lib/core-integrity.mjs';
import {chatAccount,chatRoom,chatLeadPair,oneChatRecord,chatPublicAccount,validChatId} from '@/lib/chat-security.mjs';
export async function GET(req){
 try{
  const q=new URL(req.url).searchParams,D=await db(),actor=await getUserFromRequest(req,D),u=await chatAccount(D,actor,q.get('userId'));
  if(!u)return json({error:'Forbidden'},403);
  const rooms=await D.collection('chat_rooms').find({participants:u.id}).sort({lastMessageAt:-1}).toArray(),out=[];
  for(const row of rooms){
   const r=await chatRoom(D,u,row.id);if(!r)continue;
   const archived=r.archivedBy?.includes(u.id)===true,mode=q.get('archived');
   if(mode==='true'&&!archived||mode==='false'&&archived)continue;
   const other=await oneChatRecord(D,'users',{id:r.participants.find(x=>x!==u.id)});
   const p=other?.role==='pro'?await uniqueProfile(D,other.id,other.id):null;
   const unreadCount=await D.collection('chat_messages').countDocuments({roomId:r.id,senderId:{$ne:u.id},readBy:{$ne:u.id}});
   out.push({...stripPwd(r),otherUser:chatPublicAccount(other),otherProfile:p?publicProfile(p):null,unreadCount,archived});
  }return json(out);
 }catch{return json({error:'Unable to load conversations'},503);}
}
export async function POST(req){
 try{
  const b=await req.json().catch(()=>null);if(!b||!validChatId(b.otherUserId))return json({error:'Invalid participant'},400);
  const D=await db(),actor=await getUserFromRequest(req,D),u=await chatAccount(D,actor,b.userId);
  if(!u||u.id===b.otherUserId)return json({error:'Forbidden'},403);
  const other=await oneChatRecord(D,'users',{id:b.otherUserId});
  if(!other||!['client','pro'].includes(other.role)||(other.status!=null&&other.status!=='active')||!await chatLeadPair(D,b.leadId??null,u,other))return json({error:'Forbidden'},403);
  const filter={participants:{$all:[u.id,other.id],$size:2},leadId:b.leadId??null},rows=await D.collection('chat_rooms').find(filter).limit(2).toArray();
  if(rows.length>1)return json({error:'Conversation requires reconciliation'},409);
  let r=rows[0];if(r&&!await chatRoom(D,u,r.id))return json({error:'Conversation requires reconciliation'},409);
  if(!r){r={id:uuidv4(),participants:[u.id,other.id],leadId:b.leadId??null,lastMessage:'',lastMessageAt:new Date(),createdAt:new Date()};await D.collection('chat_rooms').insertOne(r);}
  return json({ok:true,room:stripPwd(r)});
 }catch{return json({error:'Unable to create conversation'},503);}
}

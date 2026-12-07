import {messageEmailIntent} from '@/lib/communication-email.mjs';
import {db,json} from '@/lib/api-helpers';
import {v4 as uuidv4} from 'uuid';
import {broadcastToRoom} from '@/lib/chat-events';
import {getUserFromRequest} from '@/lib/jwt';
import {ownedProfile} from '@/lib/core-integrity.mjs';
import {chatAccount,chatRoom,chatLeadPair,oneChatRecord,roomFilter,publicChatMessage,validChatId} from '@/lib/chat-security.mjs';
export async function POST(req){
 try{
  const body=await req.json().catch(()=>null);
  if(!body||typeof body!=='object'||Array.isArray(body))return json({error:'Invalid message'},400);
  const {roomId,senderId,senderRole,text,replyToId}=body;
  const attachments=Array.isArray(body.attachments)?body.attachments:body.attachment?[body.attachment]:[];
  if(!validChatId(roomId)||(text!=null&&typeof text!=='string')||(!text?.trim()&&!attachments.length)||text?.length>10000||attachments.length>10||attachments.some(a=>!a||typeof a!=='object'||Array.isArray(a)))return json({error:'Invalid message'},400);
  const D=await db(),actor=await getUserFromRequest(req,D),u=await chatAccount(D,actor,senderId),room=await chatRoom(D,u,roomId);
  if(!room||(senderRole!=null&&senderRole!==u.role))return json({error:'Forbidden'},403);
  const otherId=room.participants.find(x=>x!==u.id),other=await oneChatRecord(D,'users',{id:otherId});
  if(!other||(other.status!=null&&other.status!=='active')||!await chatLeadPair(D,room.leadId,u,other))return json({error:'Room relationship unavailable'},403);
  if(u.role==='pro'&&room.leadId){
   const p=await ownedProfile(D,u,u.id),l=await oneChatRecord(D,'leads',{id:room.leadId});
   if(!p||!l)return json({error:'Lead relationship unavailable'},403);
   if(!Array.isArray(l.revealedBy)||!l.revealedBy.includes(p.id))return json({error:'Lead unlock required to send messages',unlockRequired:true,leadId:l.id,proId:p.id,cost:l.creditCost??5,proBalance:p.credits||0},402);
  }
  if(replyToId!=null&&(!validChatId(replyToId)||!await oneChatRecord(D,'chat_messages',{id:replyToId,roomId})))return json({error:'Invalid reply target'},422);
  const msg={id:uuidv4(),roomId,senderId:u.id,senderName:u.name||u.firstName||'User',senderRole:u.role,text:text?.trim()||'',replyToId:replyToId??null,attachments,notifyVia:Array.isArray(body.notifyVia)?body.notifyVia.filter(x=>['email','sms','push'].includes(x)):[],readBy:[u.id],createdAt:new Date()};
  const intent=messageEmailIntent(room,u,other,msg.createdAt);if(intent)msg.communicationEmailIntent=intent;
  const changed=await D.collection('chat_rooms').updateOne(roomFilter(room),{$set:{lastMessage:(msg.text||'Attachment').slice(0,100),lastMessageAt:msg.createdAt}});
  if(changed.matchedCount!==1)return json({error:'Room changed; retry'},409);
  await D.collection('chat_messages').insertOne(msg);
  await D.collection('notifications').insertOne({id:uuidv4(),userId:other.id,type:'message',title:'New message',body:'Open your conversation to read the message.',link:'/chat?room='+encodeURIComponent(roomId),read:false,createdAt:msg.createdAt}).catch(()=>{});
  const out=publicChatMessage(msg);broadcastToRoom(roomId,{type:'message',message:out});return json({ok:true,message:out});
 }catch{return json({error:'Unable to send message'},503);}
}

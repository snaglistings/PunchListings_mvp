import {db,json} from '@/lib/api-helpers';
import {getUserFromRequest} from '@/lib/jwt';
import {chatAccount,chatRoom,publicChatMessage} from '@/lib/chat-security.mjs';
export async function GET(req,{params}){
 try{
  const {roomId}=await params,D=await db(),u=await chatAccount(D,await getUserFromRequest(req,D),new URL(req.url).searchParams.get('userId')),r=await chatRoom(D,u,roomId);
  if(!r)return json({error:'Forbidden'},403);
  const messages=await D.collection('chat_messages').find({roomId:r.id}).sort({createdAt:1}).toArray();
  await D.collection('chat_messages').updateMany({roomId:r.id,senderId:{$ne:u.id}},{$addToSet:{readBy:u.id}});
  return json(messages.map(publicChatMessage));
 }catch{return json({error:'Unable to read conversation'},503);}
}

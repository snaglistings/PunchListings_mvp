import {db,json,stripPwd} from '@/lib/api-helpers';
import {getUserFromRequest} from '@/lib/jwt';
import {chatAccount,chatRoom,roomFilter} from '@/lib/chat-security.mjs';
export async function PATCH(req,{params}){
 try{
  const {roomId}=await params,b=await req.json().catch(()=>null);if(typeof b?.archived!=='boolean')return json({error:'Invalid archive flag'},400);
  const D=await db(),u=await chatAccount(D,await getUserFromRequest(req,D),b.userId),r=await chatRoom(D,u,roomId);
  if(!r)return json({error:'Forbidden'},403);
  const changed=await D.collection('chat_rooms').updateOne(roomFilter(r),b.archived?{$addToSet:{archivedBy:u.id}}:{$pull:{archivedBy:u.id}});
  if(changed.matchedCount!==1)return json({error:'Room changed'},409);
  return json({ok:true,room:stripPwd(await D.collection('chat_rooms').findOne(roomFilter(r)))});
 }catch{return json({error:'Unable to archive conversation'},503);}
}

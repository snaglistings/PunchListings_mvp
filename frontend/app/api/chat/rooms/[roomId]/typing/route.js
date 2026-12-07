import {db,json} from '@/lib/api-helpers';
import {broadcastToRoom} from '@/lib/chat-events';
import {getUserFromRequest} from '@/lib/jwt';
import {chatAccount,chatRoom} from '@/lib/chat-security.mjs';
export const dynamic='force-dynamic';
export async function POST(req,{params}){
 try{
  const {roomId}=await params,b=await req.json().catch(()=>null);if(typeof b?.typing!=='boolean')return json({error:'Invalid typing flag'},400);
  const D=await db(),u=await chatAccount(D,await getUserFromRequest(req,D),b.userId),r=await chatRoom(D,u,roomId);
  if(!r)return json({error:'Forbidden'},403);
  broadcastToRoom(r.id,{type:b.typing?'typing':'stop_typing',userId:u.id,userName:u.name||u.firstName||'Someone'});return json({ok:true});
 }catch{return json({error:'Unable to update typing'},503);}
}

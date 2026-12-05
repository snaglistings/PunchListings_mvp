// Preview-only capability: deliberately not an access or refresh credential.
import {db} from '@/lib/api-helpers';
import {requireAdmin} from '@/lib/rbac';
import {logAudit,ipFromReq} from '@/lib/audit';
import {signPreviewToken} from '@/lib/jwt';
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function POST(req){
 try{
  const D=await db(),actor=await requireAdmin(req,D);
  if(!actor)return reply({error:'admin only'},403);
  const body=await req.json().catch(()=>null),id=body?.targetUserId;
  if(typeof id!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(id))return reply({error:'Invalid target user'},400);
  const target=await D.collection('users').findOne({id});
  if(!target)return reply({error:'user not found'},404);
  if(!['client','pro'].includes(target.role)||(target.status&&target.status!=='active'))return reply({error:'Preview not permitted for this account'},403);
  const audit=await logAudit(D,{actorId:actor.id,actorRole:actor.role,action:'admin.impersonate',target:{type:'user',id,role:target.role},ip:ipFromReq(req),ua:req.headers.get('user-agent')});
  if(!audit)return reply({error:'Preview audit unavailable'},503);
  const token=signPreviewToken(target,actor);
  return reply({ok:true,token,tokenType:'preview',expiresIn:300,user:{id:target.id,name:target.name,role:target.role},impersonatedBy:actor.id});
 }catch{return reply({error:'Preview request failed'},500);}
}

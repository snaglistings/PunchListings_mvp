import {db} from '@/lib/api-helpers';
import {requireAdmin} from '@/lib/rbac';
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
const safeId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v)?v:null;
const safeAction=v=>typeof v==='string'&&/^[A-Za-z0-9_.-]{1,100}$/.test(v)?v:null;
const role=v=>['admin','subAdmin','moderator','client','pro'].includes(v)?v:null;
export async function GET(req){
 try{
  const D=await db();
  if(!await requireAdmin(req,D))return reply({error:'admin only'},403);
  const q=new URL(req.url).searchParams,filter={};
  if(q.has('action')){if(!safeAction(q.get('action')))return reply({error:'Invalid action'},400);filter.action=q.get('action');}
  if(q.has('actorId')){if(!safeId(q.get('actorId')))return reply({error:'Invalid actor'},400);filter.actorId=q.get('actorId');}
  const n=Number.parseInt(q.get('limit')||'100',10),limit=Number.isFinite(n)?Math.max(1,Math.min(500,n)):100;
  const projection={_id:0,id:1,actorId:1,actorRole:1,action:1,'target.type':1,'target.id':1,'target.role':1,at:1};
  const docs=await D.collection('audit_logs').find(filter,{projection}).sort({at:-1}).limit(limit).toArray();
  return reply(docs.map(d=>({id:safeId(d.id),actorId:safeId(d.actorId),actorRole:role(d.actorRole),action:safeAction(d.action),target:d.target?{type:safeAction(d.target.type),id:safeId(d.target.id),role:role(d.target.role)}:null,at:d.at instanceof Date||typeof d.at==='string'? (Number.isFinite(+new Date(d.at))?new Date(d.at).toISOString():null):null})));
 }catch{return reply({error:'Audit log unavailable'},500);}
}

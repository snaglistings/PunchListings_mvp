import {requireAdminOrSubAdmin} from '@/lib/rbac';
import {db} from '@/lib/api-helpers';

export const dynamic='force-dynamic';
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
const projection={_id:0,status:1,provider:1,mock:1,createdAt:1};
const statuses=new Set(['accepted','queued','pending','sending','sent','delivered','undelivered','failed','error','canceled','scheduled','receiving','received','read','simulated']);
function diagnostic(row){
 const date=typeof row.createdAt==='string'||row.createdAt instanceof Date?new Date(row.createdAt):null;
 return {
  status:statuses.has(row.status)?row.status:'unknown',
  provider:['mock','twilio'].includes(row.provider)?row.provider:'unknown',
  mock:typeof row.mock==='boolean'?row.mock:null,
  createdAt:date&&Number.isFinite(+date)?date.toISOString():null,
 };
}
export async function GET(req){
 try{
  const D=await db();
  if(!await requireAdminOrSubAdmin(req,D))return reply({error:'forbidden'},403);
  const requested=Number.parseInt(new URL(req.url).searchParams.get('limit')||'50',10);
  const limit=Number.isFinite(requested)?Math.max(1,Math.min(200,requested)):50;
  // Defense in depth: never retrieve message bodies, phone numbers, provider
  // identifiers or raw errors, and never return unexpected legacy fields.
  const logs=await D.collection('sms_logs').find({},{projection}).sort({createdAt:-1}).limit(limit).toArray();
  return reply(logs.map(diagnostic));
 }catch{return reply({error:'SMS logs unavailable'},500);}
}

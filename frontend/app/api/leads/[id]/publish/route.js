import {getUserFromRequest} from '@/lib/jwt';
import {db,json} from '@/lib/api-helpers';
import {publishAdminDraft} from '@/lib/admin-lead-publication.mjs';
export async function POST(req,{params}){
 try{
  const {id}=await params,D=await db(),actor=await getUserFromRequest(req,D),body=await req.json().catch(()=>null);
  const r=await publishAdminDraft(D,actor,id,body);
  return r.status===200?json({ok:true,status:'active'}):json({error:r.status===403?'Verified customer confirmation required':r.status===409?'Draft changed or is unavailable; reload':r.status===404?'Draft not found':'Explicit confirmation required'},r.status);
 }catch{return json({error:'Publication unavailable'},503);}
}

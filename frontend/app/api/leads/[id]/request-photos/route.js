import {getUserFromRequest} from '@/lib/jwt';
import {db,json} from '@/lib/api-helpers';
import {requestLeadPhotos} from '@/lib/lead-photo-email.mjs';
export async function POST(req,{params}){
 try{
  const {id}=await params,D=await db(),actor=await getUserFromRequest(req,D);
  const result=await requestLeadPhotos(D,actor,id);
  return result.status===200?json({ok:true,queued:true,alreadyRequested:!!result.alreadyRequested}):json({error:result.status===404?'Lead not found':result.status===409?'Lead changed; retry':'Photo request unavailable'},result.status);
 }catch{return json({error:'Photo request unavailable'},503);}
}

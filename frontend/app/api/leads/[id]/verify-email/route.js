import {db,json} from '@/lib/api-helpers';
import {guestVerificationEnabled,verifyGuestLead} from '@/lib/guest-lead-verification.mjs';
import {snapshotLeadRecipients} from '@/lib/lead-email.mjs';
export async function POST(req,{params}){
 try{
  if(!guestVerificationEnabled())return json({error:'Verification temporarily unavailable'},503);
  const {id}=await params,body=await req.json().catch(()=>null);
  if(body?.action!=='verify'||typeof body.token!=='string')return json({error:'Invalid verification request'},400);
  const D=await db(),result=await verifyGuestLead(D,id,body.token,snapshotLeadRecipients);
  return result?json({ok:true,status:'active'}):json({error:'Verification expired, invalid or already used'},400);
 }catch{return json({error:'Verification temporarily unavailable'},503);}
}

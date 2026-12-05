import {getUserFromRequest} from '@/lib/jwt';
import {ownedProfile,privateProfile,publicLead} from '@/lib/core-integrity.mjs';
import {db,json} from '@/lib/api-helpers';
import {purchaseLead,safeLead} from '@/lib/lead-purchase-ledger.mjs';
import {publishLeadEvent} from '@/lib/realtime';
export async function POST(req,{params}){
 try{
  const {id}=await params,body=await req.json().catch(()=>null),proId=body?.proId;
  if(typeof proId!=='string'||!proId||proId.length>128)return json({error:'Invalid professional identifier'},400);
  const D=await db(),pro=await ownedProfile(D,await getUserFromRequest(req,D),proId);
  if(!pro||pro.id!==proId)return json({error:'forbidden'},403);
  const r=await purchaseLead(D,pro,id);
  if(r.status!==200)return json({error:r.error,closed:r.status===409},r.status);
  const count=r.lead.revealedBy.length,closed=r.lead.status==='closed';
  if(r.lead.status==='cancelled')return json({error:'lead has been cancelled',cancelled:true},410);
  publishLeadEvent({type:closed?'lead_closed':'lead_revealed',proId,lead:publicLead(r.lead),unlockCount:count,slotsLeft:Math.max(0,r.cap-count)});
  return json({ok:true,alreadyRevealed:!!r.alreadyRevealed,pro:privateProfile(r.pro),lead:safeLead(r.lead),unlockCount:count,closed});
 }catch{return json({error:'Purchase outcome unavailable; retry the same lead'},503);}
}

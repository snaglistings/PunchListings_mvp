import {db,json} from '@/lib/api-helpers';
import {getUserFromRequest} from '@/lib/jwt';
import {ownedProfile} from '@/lib/core-integrity.mjs';
// Read-only compatibility endpoint. Only verified backend fulfillment grants bonuses.
export async function POST(req){
 try{
  const body=await req.json().catch(()=>null),D=await db();
  const pro=await ownedProfile(D,await getUserFromRequest(req,D),body?.proId);
  if(!pro)return json({error:'not found'},404);
  if(typeof body.sessionId!=='string'||typeof body.couponCode!=='string')return json({error:'invalid request'},400);
  const txn=await D.collection('payment_transactions').findOne({sessionId:body.sessionId,proId:pro.id,userId:pro.userId,fulfillmentVersion:1});
  if(!txn||txn.couponCode!==body.couponCode.trim().toUpperCase())return json({error:'not found'},404);
  if(txn.fulfillmentState!=='completed')return json({error:'Payment fulfillment pending'},409);
  return json({ok:true,bonus:txn.couponBonus||0,note:'Recorded by verified payment fulfillment'});
 }catch{return json({error:'Coupon unavailable'},503);}
}

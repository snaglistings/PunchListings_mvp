import {db,json} from '@/lib/api-helpers';
import {getUserFromRequest} from '@/lib/jwt';
import {ownedProfile} from '@/lib/core-integrity.mjs';
// Fail closed until verified payment-bound, idempotent coupon fulfillment exists.
export async function POST(req){
 try{
  const body=await req.json().catch(()=>null),D=await db();
  if(!await ownedProfile(D,await getUserFromRequest(req,D),body?.proId))return json({error:'not found'},404);
  return json({error:'Coupon credit fulfillment temporarily unavailable'},503);
 }catch{return json({error:'Coupon unavailable'},503);}
}

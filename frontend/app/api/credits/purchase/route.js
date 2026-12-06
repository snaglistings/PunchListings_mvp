import {db,json} from '@/lib/api-helpers';
import {getUserFromRequest} from '@/lib/jwt';
import {ownedProfile} from '@/lib/core-integrity.mjs';
// Legacy mock purchase cannot establish payment. Use verified checkout instead.
export async function POST(req){
 try{
  const body=await req.json().catch(()=>null),D=await db();
  if(!await ownedProfile(D,await getUserFromRequest(req,D),body?.proId))return json({error:'not found'},404);
  return json({error:'Legacy purchase unavailable; use verified payment checkout'},503);
 }catch{return json({error:'Purchase unavailable'},503);}
}

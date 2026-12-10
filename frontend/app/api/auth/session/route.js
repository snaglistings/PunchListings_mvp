import {db} from '@/lib/api-helpers';
import {extractToken,getSessionUser} from '@/lib/jwt';
export const dynamic='force-dynamic';
// This endpoint is authentication-only. It does not load CMS policies or
// alter any acceptance record, even when the session predates a publication.
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function GET(req){
 try{
  if(!extractToken(req))return reply({authenticated:false});
  const user=await getSessionUser(req,await db());
  return reply({authenticated:!!user});
 }catch{return reply({
  code:'SESSION_STATUS_UNAVAILABLE',
  cause:'SESSION_LOOKUP_FAILED',
  error:'Session status temporarily unavailable. Please retry.',
 },503);}
}

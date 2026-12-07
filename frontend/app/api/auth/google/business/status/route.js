import {db} from '@/lib/api-helpers';
import {getSessionUser} from '@/lib/jwt';
import {googleBusinessConfig} from '@/lib/google-business-provider.mjs';
import {businessAssociationContext,googleBusinessStorageApproved} from '@/lib/google-business-repository.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(req){
  const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
  if(!googleBusinessStorageApproved())return reply({connectEnabled:false,canRevoke:false,state:'unavailable'});
  try{
    const D=await db(),actor=await getSessionUser(req,D);
    if(actor?.role!=='pro')return reply({error:'Forbidden'},403);
    const profileId=new URL(req.url).searchParams.get('profileId');
    const {user,record}=await businessAssociationContext(D,actor,profileId);
    let connectEnabled=false;try{connectEnabled=!!googleBusinessConfig();}catch{}
    if(!record)return reply({connectEnabled,canRevoke:false,state:'not_connected'});
    const revoked=record.status==='revoked'||record.revokedAt!=null;
    const expired=!Number.isSafeInteger(record.expiresAt)||record.expiresAt<=Date.now()||record.ownerTokenVersion!==(user.tokenVersion??0);
    return reply({connectEnabled,canRevoke:!revoked,state:revoked?'revoked':expired?'expired':record.status==='verified'?'verified':'review_required',expiresAt:Number.isSafeInteger(record.expiresAt)?record.expiresAt:null,publicDisplayApproved:!revoked&&!expired&&record.publicDisplayApproved===true});
  }catch{return reply({error:'Business association unavailable'},503);}
}

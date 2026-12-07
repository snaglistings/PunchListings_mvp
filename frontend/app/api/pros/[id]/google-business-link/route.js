import {db} from '@/lib/api-helpers';
import {getSessionUser} from '@/lib/jwt';
import {googleBusinessStorageApproved,revokeGoogleBusinessAssociation} from '@/lib/google-business-repository.mjs';
import {googleBusinessLinkEnabled,loadPublicGoogleBusinessLink} from '@/lib/google-business-public-link.mjs';

export const dynamic='force-dynamic';
export async function GET(_req,{params}){
  const respond=(link,status=200)=>Response.json({link},{status,headers:{'Cache-Control':'private, no-store'}});
  if(!googleBusinessLinkEnabled())return respond(null);
  try{
    const {id}=await params;
    return respond(await loadPublicGoogleBusinessLink(await db(),id));
  }catch{return respond(null,503);}
}

 // Local association revocation only. Does not revoke a Google provider grant.
 export async function DELETE(req,{params}){
   const respond=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
   if(!googleBusinessStorageApproved())return respond({error:'Business association unavailable'},503);
   try{
     const origin=new URL(process.env.APP_ORIGIN);
     if(origin.protocol!=='https:'||origin.origin!==process.env.APP_ORIGIN||req.headers.get('origin')!==origin.origin)return respond({error:'Forbidden'},403);
     const D=await db(),actor=await getSessionUser(req,D),{id}=await params;
     if(!actor||actor.role!=='pro')return respond({error:'Forbidden'},403);
     await revokeGoogleBusinessAssociation(D,{actor,profileId:id});
     return respond({ok:true});
   }catch{return respond({error:'Business association unavailable'},403);}
 }

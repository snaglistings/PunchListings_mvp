import {db} from '@/lib/api-helpers';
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

import {db,json} from '@/lib/api-helpers';
import {getUserFromRequest} from '@/lib/jwt';
import {clientRecord,clientRecordFilter} from '@/lib/client-private-records.mjs';
export async function DELETE(req,{params}){
 try{
  const {proId}=await params,userId=new URL(req.url).searchParams.get('userId');
  if(!userId||typeof proId!=='string'||!proId)return json({error:'Invalid request'},400);
  const D=await db(),actor=await getUserFromRequest(req,D);
  const {status,profile}=await clientRecord(D,actor,userId);
  if(status!==200)return json({error:'Favorites unavailable'},status);
  const changed=await D.collection('client_profiles').updateOne(clientRecordFilter(profile),{$pull:{favorites:proId}});
  if(!changed.matchedCount)return json({error:'Profile changed; reload'},409);
  return json({ok:true});
 }catch{return json({error:'Favorites unavailable'},500);}
}

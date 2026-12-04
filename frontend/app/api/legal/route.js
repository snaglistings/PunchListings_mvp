import {db,json} from '@/lib/api-helpers';
import {extractToken,getSessionUser} from '@/lib/jwt';
import {currentPolicies,acceptanceStatus,acceptancePatch,archivePolicies} from '@/lib/legal-policies.mjs';
export const dynamic='force-dynamic';
export async function GET(req){
 try{
  const statusOnly=new URL(req.url).searchParams.get('status')==='1';
  if(statusOnly&&!extractToken(req))return json({authenticated:false,required:false});
  const D=await db(),policies=await currentPolicies(D);
  const user=await getSessionUser(req,D);
  const status=user?acceptanceStatus(user,policies):[];
  return json({authenticated:!!user,required:!!user&&status.some(p=>!p.accepted),policies,status});
 }catch{return json({error:'Policies temporarily unavailable. Please retry.'},503);}
}
export async function POST(req){
 try{
  const D=await db(),user=await getSessionUser(req,D);
  if(!user)return json({error:'Sign in to accept policies'},401);
  const body=await req.json().catch(()=>null),policies=await currentPolicies(D);
  const patch=acceptancePatch(body?.agreements,policies);
  if(!patch)return json({error:'Policies changed or acceptance is incomplete. Review all three again.'},409);
  await archivePolicies(D,policies);
  const history=policies.map(p=>({slug:p.slug,version:p.version,at:patch[({terms:'acceptedTos',privacy:'acceptedPrivacy',guidelines:'acceptedGuidelines'})[p.slug]].at}));
  const result=await D.collection('users').updateOne({id:user.id,tokenVersion:user.tokenVersion??null},{$set:patch,$push:{policyAcceptanceHistory:{$each:history}}});
  if(!result.matchedCount)return json({error:'Session changed. Sign in again.'},409);
  return json({ok:true});
 }catch{return json({error:'Could not record acceptance. Please retry.'},503);}
}

import {accountRecordBinding,sameAccountRecordId} from '@/lib/session-record-binding.mjs';
import {db,json} from '@/lib/api-helpers';
import {extractToken,getSessionUser} from '@/lib/jwt';
import {currentPolicies,acceptanceStatus,acceptancePatch,archivePolicies,hasCurrentAcceptance,acceptanceEvidenceToPreserve,POLICY_FIELDS} from '@/lib/legal-policies.mjs';
export const dynamic='force-dynamic';
export async function GET(req){
 try{
  const statusOnly=new URL(req.url).searchParams.get('status')==='1';
  if(statusOnly&&!extractToken(req))return json({authenticated:false,required:false});
  const D=await db(),policies=await currentPolicies(D);
  const user=await getSessionUser(req,D);
  const status=user?acceptanceStatus(user,policies):[];
  return json({authenticated:!!user,required:false,registrationOnly:true,policies,status});
 }catch{return json({error:'Policies temporarily unavailable. Please retry.'},503);}
}
// Compatibility endpoint for explicit, voluntary acceptance; never a login gate.
export async function POST(req){
 try{
  const D=await db(),user=await getSessionUser(req,D,{includeRecordId:true});
  if(!user||!accountRecordBinding(user))return json({error:'Sign in to accept policies'},401);
  const body=await req.json().catch(()=>null),policies=await currentPolicies(D);
  const patch=acceptancePatch(body?.agreements,policies);
  if(!patch)return json({error:'Policies changed or acceptance is incomplete. Review all three again.'},409);
  if(hasCurrentAcceptance(user,policies))return json({ok:true});
  await archivePolicies(D,policies);
  const history=[
   ...acceptanceEvidenceToPreserve(user),
   ...policies.map(p=>({slug:p.slug,version:p.version,at:patch[POLICY_FIELDS[p.slug]].at})),
  ];
  // Compare-and-set all previous fields. A concurrent acceptance cannot replace
  // the originals before this same atomic write has preserved their exact data.
  const filter={_id:user._id,id:user.id,email:user.email,role:user.role,status:user.status??null,tokenVersion:user.tokenVersion??null};
  for(const field of Object.values(POLICY_FIELDS)){
   filter[field]=Object.hasOwn(user,field)?{$eq:user[field]}:{$exists:false};
  }
  const result=await D.collection('users').updateOne(filter,{$set:patch,$push:{policyAcceptanceHistory:{$each:history}}});
  if(!result.matchedCount){
   const latest=await getSessionUser(req,D,{includeRecordId:true});
   if(latest&&sameAccountRecordId(latest._id,user._id)&&hasCurrentAcceptance(latest,await currentPolicies(D)))return json({ok:true});
   return json({error:'Session or policies changed. Reload and retry.'},409);
  }
  return json({ok:true});
 }catch{return json({error:'Could not record acceptance. Please retry.'},503);}
}

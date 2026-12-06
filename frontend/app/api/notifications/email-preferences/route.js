import {getDb} from '@/lib/mongodb';
import {getUserFromRequest} from '@/lib/jwt';
import {json} from '@/lib/api-helpers';
import {readEmailPreferences,emailPreferencePatch,preferenceAccount,preferenceAccountFilter} from '@/lib/notification-preferences.mjs';
export const dynamic='force-dynamic';
export async function GET(req){
 const D=await getDb(),actor=await getUserFromRequest(req,D);
 if(!actor)return json({error:'unauthorized'},401);
 const u=await preferenceAccount(D,actor);
 return u?json(readEmailPreferences(u)):json({error:'account unavailable'},404);
}
export async function PATCH(req){
 const body=await req.json().catch(()=>null),patch=emailPreferencePatch(body);
 const D=await getDb(),actor=await getUserFromRequest(req,D);
 if(!actor)return json({error:'unauthorized'},401);
 const u=await preferenceAccount(D,actor);
 if(!u)return json({error:'account unavailable'},404);
 if(!patch)return json({error:'invalid preference'},400);
 if(Object.keys(patch).length){
  const result=await D.collection('users').updateOne(preferenceAccountFilter(u),{$set:patch});
  if(result.matchedCount!==1)return json({error:'account changed; reload'},409);
 }
 return json({ok:true});
}

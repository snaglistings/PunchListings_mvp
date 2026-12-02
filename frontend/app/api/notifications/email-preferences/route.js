import {db,json} from '@/lib/api-helpers';
import {getUserFromRequest} from '@/lib/jwt';
import {jobEmailNames} from '@/lib/job-email';
export async function GET(req){
 const D=await db(),user=await getUserFromRequest(req,D);
 if(!user)return json({error:'unauthorized'},401);
 return json(Object.fromEntries(jobEmailNames.map(n=>[n,user.emailPreferences?.[n]===true])));
}
export async function PATCH(req){
 const D=await db(),user=await getUserFromRequest(req,D);
 if(!user)return json({error:'unauthorized'},401);
 const body=await req.json(),patch={};
 for(const [key,value] of Object.entries(body||{})){
 if(!jobEmailNames.includes(key)||typeof value!=='boolean')return json({error:'invalid preference'},400);
 patch['emailPreferences.'+key]=value;
 }
 if(Object.keys(patch).length)await D.collection('users').updateOne({id:user.id},{$set:patch});
 return json({ok:true});
}

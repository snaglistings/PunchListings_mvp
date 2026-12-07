import {runtimeBuildIdentity} from '@/lib/runtime-build-identity.mjs';
import {getDb} from '@/lib/mongodb';
import {requireAdmin} from '@/lib/rbac';
import {currentPolicies} from '@/lib/legal-policies.mjs';
export const dynamic='force-dynamic';
export const runtime='nodejs';
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
async function bounded(fn,ms=5000){
 let timer;
 try{return await Promise.race([Promise.resolve().then(fn),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),ms);})]);}
 finally{clearTimeout(timer);}
}
export async function GET(req){
 try{
  const D=await bounded(getDb);
  if(!await bounded(()=>requireAdmin(req,D)))return reply({error:'forbidden'},403);
  const [database,backend,policies]=await Promise.all([
   bounded(()=>D.command({ping:1},{maxTimeMS:2000})).then(()=> 'available',()=> 'unavailable'),
   (async()=>{try{
    const res=await fetch('http://127.0.0.1:8001/openapi.json',{signal:AbortSignal.timeout(2500),cache:'no-store',redirect:'error'});
    if(!res.ok)return 'unavailable';
    const body=await res.json();return typeof body?.openapi==='string'?'available':'unavailable';
   }catch{return 'unavailable';}})(),
   bounded(()=>currentPolicies(D)).then(rows=>rows.map(({slug,version,updatedAt})=>({slug,version,updatedAt})),()=>null)
  ]);
  const identity=await runtimeBuildIdentity();
  return reply({checkedAt:new Date().toISOString(),frontend:'available',backend,database,policies,
    buildSha:identity.declaredSha,artifactBuildId:identity.artifactId,buildSourceBinding:identity.sourceBinding,
    environment:process.env.NODE_ENV==='production'?'production-mode':'development-mode',
    uptimeSeconds:Math.floor(process.uptime()),
    email:{configured:!!(process.env.RESEND_API_KEY&&process.env.RESEND_FROM_EMAIL),delivery:'unverified'},
    sms:{configured:!!(process.env.TWILIO_ACCOUNT_SID&&process.env.TWILIO_AUTH_TOKEN&&process.env.TWILIO_FROM_NUMBER),mode:process.env.TWILIO_MODE==='live'&&process.env.SMS_LIVE_APPROVED==='true'?'live requested':'mock',delivery:'unverified'},
    releaseValidation:'not evaluated by runtime health check'
  });
 }catch{return reply({error:'System status unavailable; database or authorization check failed'},503);}
}

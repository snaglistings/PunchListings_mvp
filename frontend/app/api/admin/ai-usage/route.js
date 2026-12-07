import {getDb} from '@/lib/mongodb';
import {requireAdmin} from '@/lib/rbac';
export const dynamic='force-dynamic';
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
const count=v=>Number.isSafeInteger(v)&&v>=0?v:0;
const rate=v=>typeof v==='string'&&/^(?:0|[1-9]\d*)(?:\.\d{1,8})?$/.test(v)&&Number(v)<=10000?Number(v):null;
export async function GET(req){
 try{
  const D=await getDb();
  if(!await requireAdmin(req,D))return reply({error:'forbidden'},403);
  const day=new URL(req.url).searchParams.get('day')||new Date().toISOString().slice(0,10);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(Date.parse(day))||new Date(day).toISOString().slice(0,10)!==day)return reply({error:'Invalid UTC day'},400);
  const row=await D.collection('ai_classification_usage').findOne({_id:day+':global',scope:'global'});
  const input=count(row?.prompt_tokens),output=count(row?.completion_tokens),attempts=count(row?.attempts),responses=count(row?.responses),unknown=count(row?.unknown_usage_responses);
  const inRate=rate(process.env.GROQ_INPUT_USD_PER_MILLION),outRate=rate(process.env.GROQ_OUTPUT_USD_PER_MILLION);
  return reply({day,model:'openai/gpt-oss-20b',attempts,responses,promptTokens:input,completionTokens:output,unknownUsageResponses:unknown,unaccountedAttempts:Math.max(0,attempts-responses),
   estimatedKnownUsageUsd:inRate===null||outRate===null?null:(input*inRate+output*outRate)/1000000,
   estimateComplete:false,notice:'Estimate of recorded token usage at configured current rates; not provider billing. Compare with Groq console.'});
 }catch{return reply({error:'AI usage unavailable'},503);}
}

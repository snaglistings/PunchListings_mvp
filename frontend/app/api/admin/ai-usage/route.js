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
  const collection=D.collection('ai_classification_usage');
  const row=await collection.findOne({_id:day+':global',scope:'global'});
  const reviewBefore=new Date(Date.now()-90*86400000).toISOString().slice(0,10);
  const review=await collection.find({scope:'account',day:{$lt:reviewBefore}},{projection:{_id:1}}).sort({day:1}).limit(1001).toArray();
  const input=count(row?.prompt_tokens),output=count(row?.completion_tokens),attempts=count(row?.attempts),responses=count(row?.responses),unknown=count(row?.unknown_usage_responses);
  const inRate=rate(process.env.GROQ_INPUT_USD_PER_MILLION),outRate=rate(process.env.GROQ_OUTPUT_USD_PER_MILLION);
  return reply({day,model:'openai/gpt-oss-20b',attempts,responses,promptTokens:input,completionTokens:output,unknownUsageResponses:unknown,unaccountedAttempts:Math.max(0,attempts-responses),
   reservedCostMicroUsd:Number.isSafeInteger(row?.reserved_cost_microusd)&&row.reserved_cost_microusd>=0?row.reserved_cost_microusd:null,
   estimatedKnownUsageUsd:inRate===null||outRate===null?null:(input*inRate+output*outRate)/1000000,
   retentionReview:{before:reviewBefore,accountRows:Math.min(review.length,1000),hasMore:review.length>1000,automaticDeletion:false},
   estimateComplete:false,notice:'Estimate of recorded token usage at configured current rates; not provider billing. Compare with Groq console.'});
 }catch{return reply({error:'AI usage unavailable'},503);}
}

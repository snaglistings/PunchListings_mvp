import {isDeepStrictEqual} from 'node:util';
import {STAGING_COLLECTION_SPECS} from './staging-schema.mjs';
// Durable, conservative Google Places attempt accounting. No schema creation or I/O at import.
export const PLACES_USAGE_COLLECTION='google_places_usage';
export const PLACES_USAGE_INDEX='places_usage_day_review';
const integer=(v,max)=>typeof v==='string'&&/^[1-9][0-9]*$/.test(v)&&Number.isSafeInteger(Number(v))&&Number(v)<=max?Number(v):null;
export function placesBudget(env=process.env){
  const attempts=integer(env.GOOGLE_PLACES_MAX_ATTEMPTS_DAILY,10000);
  const unit=integer(env.GOOGLE_PLACES_MAX_ATTEMPT_COST_MICROUSD,100000000);
  const daily=integer(env.GOOGLE_PLACES_DAILY_BUDGET_MICROUSD,1000000000);
  if(env.GOOGLE_PLACES_BUDGET_BOUND_APPROVED!=='true'||attempts===null||unit===null||daily===null||unit>daily)
    throw Error('PLACES_BUDGET_UNQUALIFIED');
  return {attempts,unit,daily};
}
export async function reservePlacesAttempt(D,env=process.env,now=new Date()){
  const cfg=placesBudget(env);
  const day=now.toISOString().slice(0,10);
  // A named index alone cannot prove that malformed usage rows are rejected.
  const metadata=await D.listCollections({name:PLACES_USAGE_COLLECTION},{nameOnly:false}).toArray();
  const options=metadata.length===1&&metadata[0].type==='collection'?metadata[0].options:null;
  if(!options||!isDeepStrictEqual(options.validator,STAGING_COLLECTION_SPECS[PLACES_USAGE_COLLECTION].validator)
      ||(options.validationLevel??'strict')!=='strict'||(options.validationAction??'error')!=='error')
    throw Error('PLACES_USAGE_UNQUALIFIED');
  const c=D.collection(PLACES_USAGE_COLLECTION);
  const indexes=await c.listIndexes().toArray();
  if(!indexes.some(i=>i.name===PLACES_USAGE_INDEX&&Object.keys(i.key).length===1&&i.key.day===1
      &&!i.partialFilterExpression&&i.sparse!==true&&i.hidden!==true)
      ||indexes.some(i=>Object.hasOwn(i,'expireAfterSeconds')))throw Error('PLACES_USAGE_UNQUALIFIED');
  const id='global:'+day;
  // The reviewed collection/index must exist. Initialization is idempotent.
  try{await c.updateOne({_id:id},{$setOnInsert:{day,attempts:0,reservedMicroUsd:0,createdAt:now}},{upsert:true});}
  catch(e){if(e?.code!==11000)throw e;}
  // One atomic conditional update reserves the attempt AND conservative cost.
  // Never release a reservation after a failed or ambiguous transport.
  const result=await c.updateOne({_id:id,day,attempts:{$type:['int','long'],$gte:0,$lt:cfg.attempts},
    reservedMicroUsd:{$type:['int','long'],$gte:0,$lte:cfg.daily-cfg.unit}},{$inc:{attempts:1,reservedMicroUsd:cfg.unit}});
  return result.modifiedCount===1;
}

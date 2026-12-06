import {databaseConfig,verifyIdentity,verifyReadiness} from './database-config.mjs';
const CLAIM='synthetic-readiness-v1';
const ID='pl-staging-01-v1';
// Only the specifically approved managed staging instance or the dedicated disposable CI namespace.
export function provisionConfig(env=process.env){
 const c=databaseConfig(env);
 if(env.CONFIRM_SYNTHETIC_PROVISION!=='true')throw Error('Explicit synthetic provisioning confirmation required');
 if(c.mode==='staging'&&c.host==='pl-staging-01.ygcv3mk.mongodb.net'&&c.name==='punchlistings_staging'&&c.instance===ID&&new URL(c.uri).username==='pl_staging_app')return c;
 if(c.mode==='isolated'&&c.name==='policy_staging_mdb_provision_ci'&&env.GITHUB_ACTIONS==='true')return c;
 throw Error('Synthetic provisioning target refused');
}
export async function provisionSynthetic(D,env=process.env){
 const c=provisionConfig(env);await verifyIdentity(D,c);
 const infra=D.collection('infrastructure_checks'),instance=c.instance??'ci-disposable';
 const prior=await infra.findOne({_id:CLAIM});
 if(prior){
  if(prior.state!=='completed'||prior.instance!==instance)throw Error('Incomplete or mismatched provisioning; manual review required');
  await verifyReadiness(D,c);return {status:'already-completed'};
 }
 const names=(await D.listCollections().toArray()).map(x=>x.name);
 if(names.some(n=>n!=='infrastructure_checks'))throw Error('Existing collections; refusing to initialize');
 // Only previously recorded identity and synthetic infrastructure test markers are permitted.
 const unexpected=await infra.findOne({_id:{$nin:['environment','mdb-synthetic-unique-marker-b109aee']}},{projection:{_id:1}});
 if(unexpected)throw Error('Unexpected infrastructure record; review required');
 try{await infra.insertOne({_id:CLAIM,state:'initializing',instance,createdAt:new Date()});}
 catch(e){if(e.code===11000)throw Error('Provisioning already claimed; do not retry automatically');throw e;}
 if((await D.listCollections().toArray()).some(x=>x.name!=='infrastructure_checks'))throw Error('Concurrent database change; manual review required');
 // No deletes, overwrites, real accounts, credit grants, external content or provider calls.
 await D.collection('users').createIndex({email:1},{unique:true});
 await D.collection('credits_transactions').createIndex({stripeSessionId:1},{unique:true,partialFilterExpression:{stripeSessionId:{$type:'string'}},name:'uniq_stripeSessionId'});
 await D.collection('settings').insertOne({_id:'synthetic-settings-v1',id:'global',siteName:'PunchListings STAGING',tagline:'Synthetic database readiness only',theme:'blue-collar',logoUrl:'',headerLabels:{findPros:'Find Pros',forPros:'For Pros',howItWorks:'How It Works'},ctaLabel:'Find Pros',creditsPerMonth:0,leadCost:5,synthetic:true,updatedAt:new Date()});
 const done=await infra.updateOne({_id:CLAIM,state:'initializing',instance},{$set:{state:'completed',completedAt:new Date()}});
 if(done.modifiedCount!==1)throw Error('Provisioning claim not completed');
 await verifyReadiness(D,c);
 return {status:'completed'};
}

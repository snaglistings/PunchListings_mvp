import {assertRuntime} from './build-safety.mjs';
import {STAGING_PROVISIONING_ID,STAGING_READINESS_CLAIM_ID,STAGING_READINESS_VERSION,STAGING_COLLECTION_SPECS} from './staging-schema.mjs';
import {buildStagingFixtures} from './staging-fixtures.mjs';
import {createHash} from 'node:crypto';
import {hasIsolatedStagingGroqConfiguration} from './provider-safety.mjs';
const stable=v=>v instanceof Date?JSON.stringify(v.toISOString()):Array.isArray(v)?'['+v.map(stable).join(',')+']':v&&typeof v==='object'?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}':JSON.stringify(v);
export function expectedManifestHash(c,fixtures=buildStagingFixtures()){return createHash('sha256').update(stable({readinessVersion:STAGING_READINESS_VERSION,target:{mode:c.mode,name:c.name,host:c.host||null,instance:c.instance||null},collections:STAGING_COLLECTION_SPECS,fixtures:fixtures.hashes})).digest('hex');}
export const PRODUCTION_READINESS_CLAIM_ID='production-readiness-v1';
export const PRODUCTION_READINESS_VERSION=1;
export function expectedProductionManifestHash(c){return createHash('sha256').update(stable({readinessVersion:PRODUCTION_READINESS_VERSION,target:{mode:c.mode,name:c.name,host:c.host||null,instance:c.instance||null},collections:STAGING_COLLECTION_SPECS})).digest('hex');}
const providers=['RESEND_API_KEY','STRIPE_API_KEY','STRIPE_SECRET_KEY','STRIPE_WEBHOOK_SECRET','TWILIO_AUTH_TOKEN','TWILIO_ACCOUNT_SID','OPENAI_API_KEY','GROQ_API_KEY','GOOGLE_AI_API_KEY','GOOGLE_PLACES_API_KEY','GOOGLE_OAUTH_CLIENT_ID','GOOGLE_OAUTH_CLIENT_SECRET','GOOGLE_BUSINESS_CLIENT_ID','GOOGLE_BUSINESS_CLIENT_SECRET','GOOGLE_BUSINESS_TOKEN_ENCRYPTION_KEY','EMERGENT_LLM_KEY','LANDING_MEDIA_BUCKET_ID','PRODUCTION_LANDING_MEDIA_BUCKET_ID','NEXT_PUBLIC_STRIPE_PK','VAPID_PRIVATE_KEY'];
const STAGING_DATABASE_USER='pl_staging_app';
const fail=()=>{throw Error('Database environment configuration refused')};
export function databaseConfig(env=process.env){
 assertRuntime('Database configuration',env);
 const mode=env.APP_ENV||(env.NODE_ENV==='development'?'development':'');
 if(!['development','isolated','staging','production'].includes(mode)||(env.NODE_ENV==='production'&&mode==='development'))fail();
 const name=env.DB_NAME,uri=env.MONGO_URL;
 if(!name||!uri)fail();
 if(mode==='development'){
  if(!['punchlistings','punchlistings_dev'].includes(name)||!['mongodb://localhost:27017','mongodb://127.0.0.1:27017','mongodb://127.0.0.1:27017/'+name].includes(uri))fail();
  return {mode,name,uri,managed:false};
 }
 const stagingGroqSafe=mode==='staging'&&hasIsolatedStagingGroqConfiguration(env);
 if(mode==='staging'&&!stagingGroqSafe)fail();
 const activeProviders=providers.filter(k=>!(stagingGroqSafe&&k==='GROQ_API_KEY'));
 if(mode!=='production'&&(activeProviders.some(k=>env[k])||env.STRIPE_ENABLE_CASHAPP==='1'||env.TWILIO_MODE!=='mock'||env.SMS_LIVE_APPROVED!=='false'))fail();
 if(mode==='isolated'){
  if(env.CONFIRM_ISOLATED_STAGING!=='true'||!/^policy_staging_[A-Za-z0-9_]+$/.test(name)||uri!=='mongodb://127.0.0.1:42491/'+name)fail();
  return {mode,name,uri,managed:false};
 }
 if(name!==(mode==='staging'?'punchlistings_staging':'punchlistings_prod'))fail();
 let url;try{url=new URL(uri)}catch{fail()}
 const host=env.DB_EXPECTED_HOST,instance=env.DB_INSTANCE_ID;
  if(url.protocol!=='mongodb+srv:'||!host||!/^([a-z0-9-]+\.)+mongodb\.net$/.test(host)||url.hostname!==host||url.port||url.hash||url.pathname!=='/'+name||!url.username||!url.password||!/^pl-[a-z0-9-]{8,80}$/.test(instance??''))fail();
 if(mode==='staging'&&decodeURIComponent(url.username)!==STAGING_DATABASE_USER)fail();
 const seen=new Set();
 const allowed=new Map([['retryWrites',v=>v==='true'],['w',v=>v==='majority'],['appName',v=>/^[a-zA-Z0-9_-]{1,60}$/.test(v)],['authSource',v=>v==='admin'],['tls',v=>v==='true']]);
 for(const [key,value] of url.searchParams){
  if(seen.has(key.toLowerCase())||!allowed.get(key)?.(value))fail();seen.add(key.toLowerCase());
 }
  if(url.searchParams.get('retryWrites')!=='true'||url.searchParams.get('w')!=='majority'||(mode==='staging'&&url.searchParams.get('authSource')!=='admin'))fail();
 return {mode,name,uri,host,instance,managed:true};
}
export async function verifyIdentity(D,c){
 if(D.databaseName!==c.name)throw Error('Database identity mismatch');
 if(c.managed){
  const marker=await D.collection('infrastructure_checks').findOne({_id:'environment'},{projection:{environment:1,database:1,instance:1}});
  if(!marker||marker.environment!==c.mode||marker.database!==c.name||marker.instance!==c.instance)throw Error('Database identity mismatch');
 }
}
export async function verifyReadiness(D,c,{allowProvisioning=false}={}){
 await verifyIdentity(D,c);
 await D.command({ping:1});
 if(c.mode==='staging'){
   const claim=await D.collection('infrastructure_checks').findOne({_id:STAGING_READINESS_CLAIM_ID},{projection:{state:1,instance:1,planVersion:1,readinessVersion:1,fixtureSet:1,manifestHash:1}});
   if(claim?.state!=='completed'||claim.instance!==c.instance||claim.planVersion!==1||claim.readinessVersion!==STAGING_READINESS_VERSION||claim.fixtureSet!==STAGING_PROVISIONING_ID||claim.manifestHash!==expectedManifestHash(c))throw Error('Approved staging provisioning required');
 }
 if(c.mode==='production'&&!allowProvisioning){
  const claim=await D.collection('infrastructure_checks').findOne({_id:PRODUCTION_READINESS_CLAIM_ID},{projection:{state:1,instance:1,planVersion:1,readinessVersion:1,manifestHash:1}});
  if(claim?.state!=='completed'||claim.instance!==c.instance||claim.planVersion!==1||claim.readinessVersion!==PRODUCTION_READINESS_VERSION||claim.manifestHash!==c.expectedManifestHash||claim.manifestHash!==expectedProductionManifestHash(c))throw Error('Approved production provisioning required');
 }
   const settings=await D.collection('settings').find({id:'global'},{projection:{_id:1,synthetic:1,provisioningId:1,environment:1,provisioningVersion:1}}).limit(2).toArray();
 if(settings.length!==1)throw Error('Approved database provisioning required');
  if(c.mode==='staging'&&(settings[0].synthetic!==true||settings[0].provisioningId!==STAGING_PROVISIONING_ID))throw Error('Approved staging settings fixture required');
  if(c.mode==='production'&&(settings[0].synthetic!==false||settings[0].environment!=='production'||settings[0].provisioningVersion!==PRODUCTION_READINESS_VERSION))throw Error('Approved production settings required');
 for(const [collection,key,partial] of [['users','email',null],['credits_transactions','stripeSessionId',{stripeSessionId:{$type:'string'}}]]){
  const indexes=await D.collection(collection).listIndexes().toArray();
  if(!indexes.some(i=>i.unique===true&&Object.keys(i.key).length===1&&i.key[key]===1&&!i.sparse&&(partial?JSON.stringify(i.partialFilterExpression)===JSON.stringify(partial):!i.partialFilterExpression)))throw Error('Required database index not qualified');
 }
}
export function connectionPool(makeClient){
 let pending=null,client=null,configuration=null;
 return {
 async get(c){
  const key=JSON.stringify(c);
  if(configuration&&configuration!==key)throw Error('Database configuration changed; restart required');
  if(!pending){
   configuration=key;
   pending=Promise.resolve().then(async()=>{let candidate;try{candidate=makeClient(c.uri);await candidate.connect();const D=candidate.db(c.name);await verifyReadiness(D,c);client=candidate;return D}catch{if(candidate)await candidate.close().catch(()=>{});pending=null;configuration=null;throw Error('Database unavailable or unqualified')}});
  }
  const D=await pending;
  await verifyIdentity(D,c);
  return D;
 },
 async close(){if(pending)await pending.catch(()=>{});await client?.close();client=null;pending=null;configuration=null;}
 };
}

// Only explicit disposable confirmation may infer isolated mode; managed use never infers a target.
export function runtimeDatabaseConfig(env=process.env){
 const explicit={...env,APP_ENV:env.APP_ENV||(env.CONFIRM_ISOLATED_STAGING==='true'?'isolated':undefined)};
 const c=databaseConfig(explicit);
 if(c.mode==='staging'){
  const hash=expectedManifestHash(c);
  if(env.DB_EXPECTED_MANIFEST_HASH!==hash)throw Error('Expected staging manifest hash must match this release');
  return {...c,expectedManifestHash:hash};
 }
  if(c.mode==='production'){
   const hash=expectedProductionManifestHash(c);
   if(env.DB_EXPECTED_MANIFEST_HASH!==hash)throw Error('Expected production manifest hash must match this release');
   return {...c,expectedManifestHash:hash};
  }
 return c;
}

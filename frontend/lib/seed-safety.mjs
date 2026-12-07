// No runtime path may treat absent settings as permission to reset records.
export function isDisposableDemoDatabase(D,env=process.env){
 const name=env.DB_NAME;
 return typeof name==='string'&&/^policy_staging_[A-Za-z0-9_]+$/.test(name)&&
 D?.databaseName===name&&env.MONGO_URL===`mongodb://127.0.0.1:42491/${name}`&&
 env.CONFIRM_ISOLATED_STAGING==='true'&&env.TWILIO_MODE==='mock'&&env.SMS_LIVE_APPROVED==='false'&&
 !['RESEND_API_KEY','STRIPE_API_KEY','STRIPE_SECRET_KEY','STRIPE_WEBHOOK_SECRET','OPENAI_API_KEY','GROQ_API_KEY','GOOGLE_AI_API_KEY','TWILIO_AUTH_TOKEN'].some(key=>env[key]);
}
async function requireEmpty(D,allowClaim=false){
 const entries=await D.listCollections({}, {nameOnly:true}).toArray();
 for(const {name} of entries){
  if(name.startsWith('system.')||(allowClaim&&name==='demo_initialization'))continue;
  if(await D.collection(name).findOne({}, {projection:{_id:1}}))throw Error('Demo initialization refused: database contains records');
 }
}
export async function claimEmptyDemoDatabase(D,env=process.env){
 if(!isDisposableDemoDatabase(D,env))throw Error('Demo initialization requires a confirmed disposable loopback database');
 // Check every collection, including unknown future accounting ledgers.
 await requireEmpty(D);
 // Unique Mongo _id is a cross-process one-time claim. Never auto-clear an
 // interrupted claim; discard the isolated database and create a fresh one.
 try{
  await D.collection('demo_initialization').insertOne({_id:'initial-demo-seed',state:'initializing',createdAt:new Date()});
 }catch(err){
  if(err.code===11000)throw Error('Demo initialization already claimed');
  throw err;
 }
 await requireEmpty(D,true);
}

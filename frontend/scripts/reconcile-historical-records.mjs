// Read-only inspection of a disposable restore. Never apply or infer bindings.
import {MongoClient} from 'mongodb';
import {historicalReviewPlan,historicalSkillPlan} from '../lib/historical-record-reconciliation.mjs';
try{
 const [kind,profileId,...rest]=process.argv.slice(2),e=process.env;
 if(rest.length||!['reviews','skills'].includes(kind)||typeof profileId!=='string'||!/^[A-Za-z0-9_-]{1,255}$/.test(profileId))throw Error('Usage: node scripts/reconcile-historical-records.mjs reviews|skills PROFILE_ID');
 if(e.APP_ENV!=='isolated'||e.CONFIRM_ISOLATED_STAGING!=='true'||e.HISTORICAL_READ_ONLY_APPROVED!=='true'||e.HISTORICAL_WRITERS_STOPPED!=='true'||!/^policy_staging_[A-Za-z0-9_]+$/.test(e.DB_NAME??'')||e.MONGO_URL!=='mongodb://127.0.0.1:42491/'+e.DB_NAME)throw Error('Read-only disposable restore and stopped-writer attestation required');
 const client=new MongoClient(e.MONGO_URL,{serverSelectionTimeoutMS:3000});
 try{
  await client.connect();const D=client.db(e.DB_NAME);
  const profiles=await D.collection('pro_profiles').find({id:profileId}).limit(2).toArray();
  if(profiles.length!==1)throw Error('Unique exact profile required');
  const plan=await (kind==='reviews'?historicalReviewPlan:historicalSkillPlan)(D,profiles[0]);
  process.stdout.write(JSON.stringify({mode:'read-only',kind,...plan},null,2)+'\n');
  if(plan.status==='HOLD')process.exitCode=2;
 }finally{await client.close();}
}catch(e){process.stderr.write('Inspection held: '+String(e.message).slice(0,160)+'\n');process.exitCode=1;}

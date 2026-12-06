import {MongoClient} from 'mongodb';
import {migrationPlan,applyIsolatedMigration} from '../lib/trade-migration.mjs';
const {DB_NAME,MONGO_URL,CONFIRM_ISOLATED_STAGING}=process.env;
if(CONFIRM_ISOLATED_STAGING!=='true'||!/^policy_staging_[a-zA-Z0-9_]+$/.test(DB_NAME??'')||MONGO_URL!=='mongodb://127.0.0.1:42491/'+DB_NAME)throw Error('Use disposable staging only');
const client=new MongoClient(MONGO_URL);
try{await client.connect();const D=client.db(DB_NAME),plan=await migrationPlan(D);console.log(JSON.stringify({profiles:plan.profiles.length,leads:plan.leads.length,issues:plan.issues},null,2));if(process.argv.includes('--apply'))await applyIsolatedMigration(D,plan);}finally{await client.close()}

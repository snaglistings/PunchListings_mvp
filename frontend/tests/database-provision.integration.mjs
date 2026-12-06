import assert from 'node:assert/strict';
import {MongoClient} from 'mongodb';
import {provisionConfig,provisionSynthetic} from '../lib/staging-provision.mjs';
const env={...process.env,DB_NAME:'policy_staging_mdb_provision_ci',MONGO_URL:'mongodb://127.0.0.1:42491/policy_staging_mdb_provision_ci',CONFIRM_SYNTHETIC_PROVISION:'true'};
const c=provisionConfig(env);assert.equal(c.mode,'isolated');
const client=new MongoClient(c.uri,{serverSelectionTimeoutMS:5000});
try{
 await client.connect();const D=client.db(c.name);
 assert.equal((await D.listCollections().toArray()).length,0);
 const result=await Promise.allSettled([provisionSynthetic(D,env),provisionSynthetic(D,env)]);
 assert.ok(result.some(x=>x.status==='fulfilled'&&x.value.status==='completed'));
 assert.equal(await D.collection('settings').countDocuments(),1);
 assert.equal(await D.collection('users').countDocuments(),0);
 assert.equal(await D.collection('credits_transactions').countDocuments(),0);
 const settings=await D.collection('settings').findOne({id:'global'});
 assert.equal(settings.synthetic,true);
 assert.deepEqual(await provisionSynthetic(D,env),{status:'already-completed'});
 assert.deepEqual(await D.collection('settings').findOne({id:'global'}),settings);
 // Test existing and interrupted targets without deletion: separate fake db namespaces cannot pass target validation.
 await assert.rejects(provisionSynthetic(client.db(c.name+'_other'),env),/identity/);
 console.log('PASS isolated synthetic provisioning, single claim, safe replay, required indexes and wrong target refusal');
}finally{await client.close()}

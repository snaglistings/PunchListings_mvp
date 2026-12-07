import assert from 'node:assert/strict';
import {MongoClient} from 'mongodb';
import {
  provisionConfig,
  provisionSynthetic,
} from '../lib/staging-provision.mjs';
import {
  PRESERVED_NON_PROVISIONED_COLLECTIONS,
  STAGING_COLLECTION_NAMES,
  STAGING_COLLECTION_SPECS,
  STAGING_PROVISIONING_ID,
  STAGING_READINESS_CLAIM_ID,
  STAGING_READINESS_VERSION,
} from '../lib/staging-schema.mjs';

// This executable suite is intentionally restricted to the workflow's disposable MongoDB service.
assert.equal(process.env.APP_ENV,'isolated');
assert.equal(process.env.CONFIRM_ISOLATED_STAGING,'true');
assert.equal(process.env.DB_NAME,'policy_staging_mdb_ci');
assert.equal(process.env.MONGO_URL,'mongodb://127.0.0.1:42491/policy_staging_mdb_ci');
assert.equal(process.env.TWILIO_MODE,'mock');
assert.equal(process.env.SMS_LIVE_APPROVED,'false');
assert.equal(provisionConfig({...process.env,CONFIRM_SYNTHETIC_PROVISION:'true'}).mode,'isolated');

const targetEnv=(name)=>({
  ...process.env,
  APP_ENV:'isolated',
  CONFIRM_ISOLATED_STAGING:'true',
  DB_NAME:name,
  MONGO_URL:`mongodb://127.0.0.1:42491/${name}`,
  CONFIRM_SYNTHETIC_PROVISION:'true',
  TWILIO_MODE:'mock',
  SMS_LIVE_APPROVED:'false',
});
const baseUri='mongodb://127.0.0.1:42491';
const client=new MongoClient(baseUri,{serverSelectionTimeoutMS:5000});
const indexKey=(index)=>Object.fromEntries(Object.entries(index.key));
const counts=async(D)=>Object.fromEntries(await Promise.all(STAGING_COLLECTION_NAMES.map(async(name)=>[
  name,await D.collection(name).countDocuments(),
])));

try {
  await client.connect();

  // Concurrent initialization must produce one completed claim and preserve prior metadata.
  const D=client.db('policy_staging_mdb_provision_ci');
  const preserved={_id:'owner-preserved-marker',marker:'keep-existing-infrastructure-record'};
  await D.collection('infrastructure_checks').insertOne(preserved);
  const env=targetEnv(D.databaseName);
  const results=await Promise.allSettled([
    provisionSynthetic(D,env),
    provisionSynthetic(D,env),
  ]);
  const successful=results.filter((result)=>result.status==='fulfilled');
  assert.ok(successful.some((result)=>['completed','already-completed'].includes(result.value.status)));
  assert.ok(results.every((result)=>result.status==='fulfilled'||
    /already running|claimed|runner claimed/i.test(result.reason?.message||'')));
  const claim=await D.collection('infrastructure_checks').findOne({_id:STAGING_READINESS_CLAIM_ID});
  assert.equal(claim.state,'completed');
  assert.equal(claim.readinessVersion,STAGING_READINESS_VERSION);
  assert.equal(claim.planVersion,1);
  assert.equal(claim.fixtureSet,STAGING_PROVISIONING_ID);
  assert.equal((await D.collection('infrastructure_checks').findOne({_id:preserved._id})).marker,preserved.marker);
  const names=(await D.listCollections({}, {nameOnly:true}).toArray()).map((row)=>row.name);
  assert.ok(STAGING_COLLECTION_NAMES.every((name)=>names.includes(name)));
  assert.ok(![...PRESERVED_NON_PROVISIONED_COLLECTIONS].some((name)=>names.includes(name)));
  assert.equal(await D.collection('users').countDocuments(),3);
  assert.equal(await D.collection('credits_transactions').countDocuments(),4);
  assert.equal(await D.collection('settings').countDocuments({id:'global',synthetic:true,provisioningId:STAGING_PROVISIONING_ID}),1);

  let totalIndexes=0;
  for(const name of STAGING_COLLECTION_NAMES){
    const info=await D.listCollections({name},{nameOnly:false}).next();
    assert.ok(info?.options?.validator,`missing validator for ${name}`);
    assert.equal(info.options.validationLevel,'moderate');
    assert.equal(info.options.validationAction,'error');
    const indexes=await D.collection(name).listIndexes().toArray();
    totalIndexes+=indexes.length;
    for(const required of STAGING_COLLECTION_SPECS[name].indexes){
      assert.ok(indexes.some((actual)=>JSON.stringify(indexKey(actual))===JSON.stringify(required.key)&&
        Boolean(actual.unique)===Boolean(required.options.unique)&&
        Boolean(actual.sparse)===Boolean(required.options.sparse)&&
        (actual.expireAfterSeconds??null)===(required.options.expireAfterSeconds??null)&&
        JSON.stringify(actual.partialFilterExpression??null)===JSON.stringify(required.options.partialFilterExpression??null)),
      `missing or incompatible index ${name}`);
    }
  }


  // AI quota/evidence is provisioned empty; retained records have no TTL.
  const usage=D.collection('ai_classification_usage');
  assert.equal(await usage.countDocuments(),0);
  const usageIndexes=await usage.listIndexes().toArray();
  assert.ok(usageIndexes.some(i=>i.name==='ai_usage_scope_day_review'&&i.key.scope===1&&i.key.day===1));
  assert.ok(usageIndexes.every(i=>i.expireAfterSeconds===undefined));
  // Use a separate disposable database to exercise validator and retention.
  const usageDb=client.db('policy_staging_mdb_ai_usage_ci');
  await provisionSynthetic(usageDb,targetEnv(usageDb.databaseName));
  const history=usageDb.collection('ai_classification_usage');
  await history.insertOne({_id:'2000-01-01:global',day:'2000-01-01',scope:'global',attempts:1,createdAt:new Date('2000-01-01')});
  await assert.rejects(history.insertOne({_id:'bad',day:'bad',scope:'global',attempts:-1}),e=>e.code===121);
  await assert.rejects(history.insertOne({_id:'bad-scope',day:'2026-12-06',scope:'unknown',attempts:0}),e=>e.code===121);
  assert.equal((await history.findOne({_id:'2000-01-01:global'})).attempts,1);
  await assert.rejects(provisionSynthetic(usageDb,targetEnv(usageDb.databaseName)),/Pre-existing records in ai_classification_usage/);
  assert.equal(await history.countDocuments(),1);
  console.log('PASS AI usage schema, empty provisioning, validation, no TTL and preservation of historical evidence');

  // Repeat is a verified no-op; it must not duplicate fixtures or alter existing metadata.
  const beforeCounts=await counts(D);
  const repeat=await provisionSynthetic(D,env);
  assert.equal(repeat.status,'already-completed');
  assert.deepEqual(await counts(D),beforeCounts);
  assert.equal((await D.collection('infrastructure_checks').findOne({_id:preserved._id})).marker,preserved.marker);

  // A mid-fixture interruption leaves a failed claim; rerun resumes without duplicate rows.
  const recovery=client.db('policy_staging_mdb_recovery_ci');
  const recoveryEnv=targetEnv(recovery.databaseName);
  await assert.rejects(provisionSynthetic(recovery,recoveryEnv,{
    onStep:async(step)=>{if(step==='fixtures:leads')throw new Error('synthetic-interruption');},
  }),/synthetic-interruption/);
  assert.equal((await recovery.collection('infrastructure_checks').findOne({_id:STAGING_READINESS_CLAIM_ID})).state,'failed');
  const recovered=await provisionSynthetic(recovery,recoveryEnv);
  assert.equal(recovered.status,'recovered-and-completed');
  assert.equal(await recovery.collection('users').countDocuments(),3);
  assert.equal(await recovery.collection('leads').countDocuments(),1);

  // A name mismatch is refused before collection creation.
  const expectedName='policy_staging_mdb_identity_ci';
  const wrongDb=client.db(`${expectedName}_wrong`);
  await assert.rejects(provisionSynthetic(wrongDb,targetEnv(expectedName)),/identity mismatch/i);
  assert.equal((await wrongDb.listCollections().toArray()).length,0);

  // Simulated MongoDB code 13 proves authorization failure is fail-closed before writes.
  const deniedName='policy_staging_mdb_unauthorized_ci';
  let attemptedWrites=0;
  const denied=Object.assign(new Error('not authorized'),{code:13});
  const deniedDb={
    databaseName:deniedName,
    listCollections:()=>({toArray:async()=>[]}),
    collection:()=>({
      findOne:async()=>{throw denied;},
      insertOne:async()=>{attemptedWrites+=1;},
      updateOne:async()=>{attemptedWrites+=1;},
      bulkWrite:async()=>{attemptedWrites+=1;},
      createIndex:async()=>{attemptedWrites+=1;},
    }),
  };
  await assert.rejects(provisionSynthetic(deniedDb,targetEnv(deniedName)),(error)=>error.code===13);
  assert.equal(attemptedWrites,0);

  // Any non-fixture application record blocks initialization and remains byte-for-byte unchanged.
  const conflictDb=client.db('policy_staging_mdb_preserve_ci');
  const foreign={_id:'existing-owner-record',id:'existing-owner-record',email:'synthetic-owner@example.invalid',role:'client'};
  await conflictDb.collection('users').insertOne(foreign);
  await assert.rejects(provisionSynthetic(conflictDb,targetEnv(conflictDb.databaseName)),/Pre-existing records in users/);
  assert.deepEqual(await conflictDb.collection('users').findOne({_id:foreign._id}),foreign);
  assert.equal(await conflictDb.collection('infrastructure_checks').countDocuments({_id:STAGING_READINESS_CLAIM_ID}),0);

  console.log(`PASS isolated provision integration: concurrency, repeat, resume, identity refusal, code-13 authorization refusal, preservation; ${STAGING_COLLECTION_NAMES.length} collections and ${totalIndexes} indexes qualified.`);
} finally {
  await client.close();
}

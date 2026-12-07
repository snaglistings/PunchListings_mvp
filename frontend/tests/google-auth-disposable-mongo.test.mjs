// Opt-in REAL replica-set qualification. Never uses MONGO_URL or application database.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {assertGoogleAuthIndexes} from '../lib/google-auth-schema.mjs';
import {STAGING_COLLECTION_SPECS} from '../lib/staging-schema.mjs';
import {createGoogleLoginState,consumeGoogleLoginState,reserveOAuthCallback} from '../lib/google-oauth-state.mjs';
import {registerGoogleAccount} from '../lib/google-registration.mjs';
import {POLICY_SLUGS,policyView} from '../lib/legal-policies.mjs';
import {redeemReferral,reconcilePendingReferrals} from '../lib/referral-ledger.mjs';
import {recoverGoogleRegistrationReferral} from '../lib/google-registration.mjs';
import {historicalReviewPlan,historicalSkillPlan} from '../lib/historical-record-reconciliation.mjs';
import {writeLegacyQualifications} from '../lib/legacy-skill-write.mjs';
import {claimDocumentDelivery} from '../lib/document-delivery-ledger.mjs';
import {revisionFilter} from '../lib/document-workflow.mjs';
import {GOOGLE_ISSUER} from '../lib/google-oidc.mjs';
const uri='mongodb://127.0.0.1:27097/?directConnection=true&replicaSet=pl_disposable';
const enabled=process.env.GOOGLE_AUTH_DISPOSABLE_MONGO==='true';
test('actual disposable replica set: atomic OAuth consumption, quota and registration rollback',{
  skip:enabled?false:'explicit dedicated disposable MongoDB replica set required'
},async()=>{
  assert.equal(process.env.GOOGLE_AUTH_TEST_MONGO_URI,uri);
  for(const key of ['MONGO_URL','DB_NAME','JWT_SECRET','GOOGLE_OAUTH_CLIENT_SECRET','GOOGLE_BUSINESS_CLIENT_SECRET','GOOGLE_PLACES_API_KEY','GROQ_API_KEY','STRIPE_API_KEY','STRIPE_SECRET_KEY','RESEND_API_KEY','TWILIO_AUTH_TOKEN'])assert.ok(!process.env[key],key+' must be absent');
  const {MongoClient}=await import('mongodb');
  const client=new MongoClient(uri,{serverSelectionTimeoutMS:3000,connectTimeoutMS:3000});
  const name='google_auth_disposable_'+randomUUID().replaceAll('-','');
  let owned=false;
  const D=client.db(name);
  try{
    await client.connect();
    const hello=await client.db('admin').command({hello:1});
    assert.equal(hello.setName,'pl_disposable');assert.equal(hello.isWritablePrimary,true);
    assert.ok(Array.isArray(hello.hosts)&&hello.hosts.length===1&&hello.hosts[0]==='127.0.0.1:27097');
    assert.equal((await D.listCollections().toArray()).length,0);
    const oauthCollections=['google_oauth_states','google_oauth_start_limits','google_auth_identities','google_registration_referrals','google_business_associations'];
    for(const collection of oauthCollections){
      const spec=STAGING_COLLECTION_SPECS[collection];assert.ok(spec,collection);
      await D.createCollection(collection,{validator:spec.validator,validationLevel:'strict',validationAction:'error'});owned=true;
      for(const {key,options} of spec.indexes)await D.collection(collection).createIndex(key,options);
    }
    await assertGoogleAuthIndexes(D);
    for(const collection of ['users','pro_profiles','client_profiles','policy_versions','cms_pages','referral_redemptions','credits_transactions','notifications','settings'])await D.createCollection(collection);
    assert.equal((await D.collection('google_business_associations').listIndexes().toArray()).find(i=>i.name==='google_business_profile_unique').unique,true);
    for(const collection of ['google_auth_identities','google_registration_referrals','google_business_associations'])assert.ok((await D.collection(collection).listIndexes().toArray()).every(i=>!Object.hasOwn(i,'expireAfterSeconds')));
    await D.collection('users').createIndex({email:1},{unique:true});
    for(const collection of ['pro_profiles','client_profiles'])await D.collection(collection).createIndex({userId:1},{unique:true});
    const state=await createGoogleLoginState(D,{role:'client'});
    const consumed=await Promise.allSettled(Array.from({length:20},()=>consumeGoogleLoginState(D,{state:state.state,browserBinding:state.browserBinding})));
    assert.equal(consumed.filter(r=>r.status==='fulfilled').length,1);
    const t=Date.now(),quotas=await Promise.all(Array.from({length:40},()=>reserveOAuthCallback(D,t)));
    assert.equal(quotas.filter(Boolean).length,30);
    const input={role:'pro',name:'Fixture',agreements:Object.fromEntries(POLICY_SLUGS.map(s=>[s,policyView(s).version])),referralCode:'PRO-ABCDE'};
    const identity={issuer:GOOGLE_ISSUER,subject:'disposable-subject',email:'fixture@example.invalid',emailVerified:true};
    const args={input,identity,passwordHash:'$2b$10$synthetic-only',location:{lat:33.75,lng:-84.39}};
    const tx=async work=>{const session=client.startSession();try{return await session.withTransaction(()=>work(session),{readConcern:{level:'snapshot'},writeConcern:{w:'majority'}});}finally{await session.endSession();}};
    await assert.rejects(tx(async session=>{await registerGoogleAccount(D,session,args);throw Error('injected abort after provisioning');}),/injected abort/);
    for(const collection of ['users','pro_profiles','google_auth_identities','google_registration_referrals','policy_versions'])assert.equal(await D.collection(collection).countDocuments(),0);
    const results=await Promise.allSettled([tx(s=>registerGoogleAccount(D,s,args)),tx(s=>registerGoogleAccount(D,s,args))]);
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
    for(const collection of ['users','pro_profiles','google_auth_identities','google_registration_referrals'])assert.equal(await D.collection(collection).countDocuments(),1);
    assert.equal((await D.collection('pro_profiles').findOne()).credits,20);
    assert.equal((await D.collection('google_registration_referrals').findOne()).status,'pending');
    // Same real replica set, existing durable referral ledger, no provider dispatch.
    const registered=await D.collection('users').findOne();
    const profile=await D.collection('pro_profiles').findOne();
    await D.collection('users').insertOne({id:'fixture-referrer-user',email:'referrer@example.invalid',role:'pro',status:'active'});
    await D.collection('pro_profiles').insertOne({id:'fixture-referrer-pro',userId:'fixture-referrer-user',credits:5,referralCode:'PRO-ABCDE'});
    await D.collection('settings').insertOne({id:'global',referrerBonus:10,refereeBonus:20});
    const recovery=await Promise.allSettled(Array.from({length:10},()=>recoverGoogleRegistrationReferral(D,registered.id,redeemReferral)));
    assert.ok(recovery.some(r=>r.status==='fulfilled'&&r.value===true));
    await reconcilePendingReferrals(D);
    assert.equal((await D.collection('pro_profiles').findOne({id:profile.id})).credits,40);
    assert.equal((await D.collection('pro_profiles').findOne({id:'fixture-referrer-pro'})).credits,15);
    assert.equal(await D.collection('referral_redemptions').countDocuments({state:'completed'}),1);
    assert.equal(await D.collection('credits_transactions').countDocuments(),2);
    assert.equal(await D.collection('notifications').countDocuments(),1);
    assert.equal((await D.collection('google_registration_referrals').findOne()).status,'completed');
    // Actual replica transaction: abort preserves prior join and profile;
    // committed edit archives original join metadata before replacing it.
    await D.createCollection('pro_skills');
    const spec=STAGING_COLLECTION_SPECS.legacy_skill_write_history;
    await D.createCollection('legacy_skill_write_history',{validator:spec.validator,validationLevel:'strict',validationAction:'error'});
    for(const {key,options} of spec.indexes)await D.collection('legacy_skill_write_history').createIndex(key,options);
    const before=await D.collection('pro_profiles').findOne({_id:profile._id});
    await D.collection('pro_skills').insertOne({id:'old-join',proId:before.id,skillId:'old-skill',legacyEvidence:'keep'});
    const patch={skillIds:['new-skill'],updatedAt:new Date()};
    await assert.rejects(tx(async s=>{await writeLegacyQualifications(D,s,before,patch);throw Error('abort legacy write');}),/abort legacy write/);
    assert.equal(await D.collection('legacy_skill_write_history').countDocuments(),0);
    assert.equal((await D.collection('pro_skills').findOne()).skillId,'old-skill');
    await tx(s=>writeLegacyQualifications(D,s,before,patch));
    assert.deepEqual((await D.collection('pro_profiles').findOne({_id:before._id})).skillIds,['new-skill']);
    assert.equal((await D.collection('pro_skills').findOne()).skillId,'new-skill');
    assert.equal((await D.collection('legacy_skill_write_history').findOne()).priorJoins[0].legacyEvidence,'keep');
    // Historical plans use actual disposable BSON records, never mutate them.
    const afterSkills=await D.collection('pro_profiles').findOne({_id:before._id});
    await D.createCollection('skills');await D.collection('skills').insertOne({id:'new-skill'});
    assert.equal((await historicalSkillPlan(D,afterSkills)).status,'consistent');
    await D.collection('pro_skills').insertOne({id:'unbound-join',proId:before.id,skillId:'old-skill'});
    const drift=await historicalSkillPlan(D,afterSkills);
    assert.equal(drift.status,'HOLD');assert.deepEqual(drift.joinOnly,['old-skill']);
    assert.equal(await D.collection('pro_skills').countDocuments({proId:before.id}),2);
    await D.createCollection('reviews');await D.createCollection('jobs');
    const job={id:'historical-fixture-job',clientId:'fixture-client',assignedProId:before.id,status:'completed'};
    const createdJob=await D.collection('jobs').insertOne(job);
    await D.collection('reviews').insertOne({id:'historical-fixture-review',proId:before.id,proDocumentId:before._id,proUserId:before.userId,jobId:job.id,jobDocumentId:createdJob.insertedId,authorId:job.clientId,rating:5});
    const plan=await historicalReviewPlan(D,afterSkills);
    assert.deepEqual(plan.proposed,{rating:5,reviewsCount:1});
    await D.collection('reviews').insertOne({id:'unbound-external',proId:before.id,source:'google',rating:4});
    assert.equal((await historicalReviewPlan(D,afterSkills)).status,'HOLD');
    assert.equal(await D.collection('reviews').countDocuments({proId:before.id}),2);
    assert.deepEqual(await D.collection('pro_profiles').findOne({_id:before._id}),afterSkills);

    // Actual DB atomic race: either the deletion wins or a retained document
    // wins. No ledger is created for a deleted document; no provider invoked.
    await D.createCollection('quotes');await D.createCollection('document_deliveries');
    for(let i=0;i<10;i++){
     const doc={_id:'race-'+i,id:'race-'+i,proId:before.id};
     await D.collection('quotes').insertOne(doc);
     const [claim,removed]=await Promise.all([claimDocumentDelivery(D,'quotes',doc,{id:registered.id,role:'pro'},{channel:'email',to:'fixture@example.invalid'}),D.collection('quotes').deleteOne({...revisionFilter(doc),lastSentAt:null,dashboardDeliveredAt:null,deliveryRetentionRequired:{$ne:true}})]);
     if(removed.deletedCount===1){assert.equal(claim.status,409);assert.equal(await D.collection('document_deliveries').countDocuments({logicalId:doc.id}),0);}
     else{assert.equal(claim.invoke,true);assert.equal((await D.collection('quotes').findOne({_id:doc._id})).deliveryRetentionRequired,true);}
    }

  }finally{
    try{if(owned)await D.dropDatabase();}finally{await client.close();}
  }
});

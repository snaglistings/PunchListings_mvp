import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {STAGING_COLLECTION_NAMES,STAGING_COLLECTION_SPECS,STAGING_COLLECTION_EXCLUSIONS,STAGING_METADATA_COLLECTIONS} from '../lib/staging-schema.mjs';
test('cumulative manifest retains base collections and covers canonical accounting/outbox recovery',()=>{
 for(const name of ['calendar_write_locks','account_verifications','admin_credit_adjustments','document_deliveries','financial_review_runs','lead_purchase_claims','payment_reversal_events','referral_redemptions','refund_claims','email_outbox'])assert.ok(STAGING_COLLECTION_NAMES.includes(name),name);
 assert.equal(STAGING_COLLECTION_SPECS.calendar_write_locks.indexes.some(i=>Object.hasOwn(i.options,'expireAfterSeconds')),false);
 const payment=STAGING_COLLECTION_SPECS.payment_transactions.indexes.find(i=>i.options.name==='uniq_payment_session');
 assert.equal(payment.options.unique,true);assert.deepEqual(payment.options.partialFilterExpression,{sessionId:{$type:'string'}});
 const pricing=STAGING_COLLECTION_SPECS.pricing_overrides.indexes.find(i=>i.options.name==='uniq_active_trade_skill_pricing_override');
 assert.deepEqual(pricing.key,{serviceSlug:1,skillId:1,zip:1});assert.equal(pricing.options.unique,true);
 assert.equal(STAGING_COLLECTION_SPECS.email_outbox.indexes.some(i=>Object.hasOwn(i.options,'expireAfterSeconds')),false);
 assert.ok(STAGING_COLLECTION_SPECS.email_outbox.indexes.some(i=>i.options.name==='receipt_outbox_expired_lease'));
});
test('cumulative source literal collection references are covered; dynamic call sites require separate review',()=>{
 const root=fileURLToPath(new URL('../../',import.meta.url)),refs=new Set();
 function walk(dir){for(const e of readdirSync(dir,{withFileTypes:true})){
  const path=join(dir,e.name);
  if(e.isDirectory()){if(!['node_modules','.next','tests','__pycache__'].includes(e.name))walk(path);}
  else if(/\.(?:js|mjs|py)$/.test(e.name)){
   const s=readFileSync(path,'utf8');
   for(const m of s.matchAll(/(?:\.collection|collection)\s*\(\s*(['"])([a-z][a-z0-9_]*)\1/g))refs.add(m[2]);
   for(const m of s.matchAll(/\bD\s*\[\s*(['"])([a-z][a-z0-9_]*)\1\s*\]/g))refs.add(m[2]);
  }
 }}
 for(const p of ['frontend/app','frontend/lib','backend'])walk(join(root,p));
 const allowed=new Set([...STAGING_COLLECTION_NAMES,...Object.keys(STAGING_COLLECTION_EXCLUSIONS),...STAGING_METADATA_COLLECTIONS]);
 assert.deepEqual([...refs].filter(n=>!allowed.has(n)).sort(),[]);
});

test('all durable notification scopes have claim, lease and source recovery indexes without expiry',()=>{const s=STAGING_COLLECTION_SPECS;for(const name of ['job_outbox_pending','job_outbox_expired_lease','dispute_outbox_pending','dispute_outbox_expired_lease'])assert.ok(s.email_outbox.indexes.some(i=>i.options.name===name));assert.ok(s.jobs.indexes.some(i=>i.options.name==='job_email_recovery'));assert.ok(s.disputes.indexes.some(i=>i.options.name==='dispute_email_recovery'));for(const c of ['jobs','disputes','email_outbox'])assert.ok(s[c].indexes.every(i=>!Object.hasOwn(i.options,'expireAfterSeconds')));});

test('lead publication outbox indexes retain deterministic delivery history',()=>{const s=STAGING_COLLECTION_SPECS;for(const name of ['lead_outbox_pending','lead_outbox_expired_lease'])assert.ok(s.email_outbox.indexes.some(i=>i.options.name===name));assert.ok(s.leads.indexes.some(i=>i.options.name==='lead_email_recovery'));});

test('photo request durable outbox and recovery indexes exist',()=>{const s=STAGING_COLLECTION_SPECS;for(const n of ['photo_outbox_pending','photo_outbox_expired_lease'])assert.ok(s.email_outbox.indexes.some(i=>i.options.name===n));assert.ok(s.leads.indexes.some(i=>i.options.name==='photo_email_recovery'));});

test('OAuth ephemeral state and rate indexes expire; account, referral and business evidence do not',()=>{
 const s=STAGING_COLLECTION_SPECS;
 for(const name of ['google_oauth_states','google_oauth_start_limits'])assert.ok(s[name].indexes.some(i=>i.key.expiresAt===1&&i.options.expireAfterSeconds===0));
 for(const name of ['google_auth_identities','google_registration_referrals','google_business_associations'])assert.ok(s[name].indexes.every(i=>!Object.hasOwn(i.options,'expireAfterSeconds')));
 assert.ok(s.google_auth_identities.indexes.some(i=>i.key.userId===1&&i.options.unique===true));
 assert.ok(s.google_business_associations.indexes.some(i=>i.key.profileId===1&&i.options.unique===true));
 assert.ok(s.google_registration_referrals.indexes.some(i=>i.options.name==='google_registration_referral_recovery'));
});

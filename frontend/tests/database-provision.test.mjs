import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync, mkdtempSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, relative} from 'node:path';
import {provisionConfig, readBackupAcceptanceEvidence} from '../lib/staging-provision.mjs';
import {buildStagingFixtures, verifyStagingFixtureReconciliation} from '../lib/staging-fixtures.mjs';
import {isLiveProviderAllowed, assertLiveProviderAllowed} from '../lib/provider-safety.mjs';
import {
  PRESERVED_NON_PROVISIONED_COLLECTIONS,
  STAGING_COLLECTION_EXCLUSIONS,
  STAGING_COLLECTION_NAMES,
  STAGING_METADATA_COLLECTIONS,
} from '../lib/staging-schema.mjs';

const env={
  APP_ENV:'staging',
  DB_NAME:'punchlistings_staging',
  DB_EXPECTED_HOST:'pl-staging-01.ygcv3mk.mongodb.net',
  DB_INSTANCE_ID:'pl-staging-01-v1',
  MONGO_URL:'mongodb+srv://pl_staging_app:fixture@pl-staging-01.ygcv3mk.mongodb.net/punchlistings_staging?retryWrites=true&w=majority&authSource=admin',
  TWILIO_MODE:'mock',
  SMS_LIVE_APPROVED:'false',
  CONFIRM_SYNTHETIC_PROVISION:'true',
};

test('only the approved staging target and auth source are accepted',()=>{
  assert.equal(provisionConfig(env).mode,'staging');
});

for(const [label,override] of Object.entries({
  unconfirmed:{CONFIRM_SYNTHETIC_PROVISION:'false'},
  wrongUser:{MONGO_URL:env.MONGO_URL.replace('pl_staging_app','other')},
  wrongHost:{DB_EXPECTED_HOST:'other.mongodb.net',MONGO_URL:env.MONGO_URL.replace(env.DB_EXPECTED_HOST,'other.mongodb.net')},
  wrongInstance:{DB_INSTANCE_ID:'pl-other-instance'},
  wrongPath:{MONGO_URL:env.MONGO_URL.replace('/punchlistings_staging?','/punchlistings?')},
  missingAuthSource:{MONGO_URL:env.MONGO_URL.replace('&authSource=admin','')},
  unsafeOption:{MONGO_URL:`${env.MONGO_URL}&readPreference=secondary`},
  production:{APP_ENV:'production'},
  local:{MONGO_URL:'mongodb://localhost:27017'},
  originalDatabase:{DB_NAME:'punchlistings',MONGO_URL:env.MONGO_URL.replace('/punchlistings_staging?','/punchlistings?')},
  provider:{GROQ_API_KEY:'fixture'},
  build:{PUNCHLISTINGS_BUILD:'1'},
})) {
  test(`rejects unsafe target: ${label}`,()=>assert.throws(()=>provisionConfig({...env,...override})));
}

test('backup acceptance is a mandatory managed-staging precondition',()=>{
  assert.throws(()=>readBackupAcceptanceEvidence(env),/acceptance evidence is not recorded/);
});

test('backup evidence must contain an accepted independent restore record',()=>{
  const dir=mkdtempSync(join(tmpdir(),'pl-backup-evidence-'));
  const file=join(dir,'acceptance.json');
  const record={
    schemaVersion:1,
    recordType:'original-database-backup-acceptance',
    status:'accepted',
    sourceWorkspace:'PunchListings',
    sourceDatabase:'punchlistings',
    recordId:'synthetic-test-record',
    backupArtifactReference:'synthetic://backup-reference',
    restoreVerificationReference:'synthetic://restore-reference',
    independentVerifier:'independent-test-verifier',
    verifiedAt:'2026-12-06T00:00:00.000Z',
  };
  try {
    writeFileSync(file,JSON.stringify(record));
    const accepted=readBackupAcceptanceEvidence({...env,STAGING_BACKUP_ACCEPTANCE_FILE:file});
    assert.equal(accepted.required,true);
    assert.equal(accepted.recordId,record.recordId);
    assert.match(accepted.digest,/^[a-f0-9]{64}$/);
    writeFileSync(file,JSON.stringify({...record,independentVerifier:''}));
    assert.throws(()=>readBackupAcceptanceEvidence({...env,STAGING_BACKUP_ACCEPTANCE_FILE:file}),/incomplete/);
  } finally {
    rmSync(dir,{recursive:true,force:true});
  }
});

test('deterministic fixtures have reconciled balances, payments, refunds and relationships',()=>{
  const first=buildStagingFixtures();
  const second=buildStagingFixtures();
  assert.deepEqual(first.hashes,second.hashes);
  const checks=verifyStagingFixtureReconciliation(first);
  assert.ok(Object.values(checks).every(Boolean));
  assert.equal(first.documents.users.length,3);
  assert.equal(first.documents.credits_transactions.reduce((sum,row)=>sum+row.amount,0),first.documents.pro_profiles[0].credits);
  assert.equal(first.documents.payment_transactions[0].amount,27);
  assert.equal(first.documents.payment_transactions[0].provider,'synthetic');
});

test('staging provider calls are blocked while development and production remain enabled',()=>{
  const staging={APP_ENV:'staging'};
  assert.equal(isLiveProviderAllowed(staging),false);
  assert.throws(()=>assertLiveProviderAllowed('Stripe',staging),/disabled/);
  assert.equal(isLiveProviderAllowed({APP_ENV:'development'}),true);
  assert.equal(isLiveProviderAllowed({APP_ENV:'production'}),true);
});

test('Replit and CI workflows inherit guarded environment without storing a Mongo URI in config',()=>{
  const root=new URL('../../',import.meta.url);
  const repl=readFileSync(new URL('.replit',root),'utf8');
  const start=readFileSync(new URL('start.sh',root),'utf8');
  const workflow=readFileSync(new URL('.github/workflows/mongodb-infrastructure.yml',root),'utf8');
  assert.ok(repl.includes('args = "bash /home/runner/workspace/start.sh"'));
  assert.doesNotMatch(repl,/\b(?:MONGO_URL|JWT_SECRET|DB_NAME)\s*=/);
  assert.ok(start.includes(': "${APP_ENV:?Set APP_ENV explicitly'));
  assert.ok(start.includes(': "${MONGO_URL:?Explicit MongoDB URI required'));
  assert.ok(start.includes(': "${DB_NAME:?Explicit database name required'));
  assert.ok(workflow.includes('APP_ENV: isolated'));
  assert.ok(workflow.includes("CONFIRM_ISOLATED_STAGING: 'true'"));
  assert.ok(workflow.includes('DB_NAME: policy_staging_mdb_ci'));
  assert.ok(workflow.includes('MONGO_URL: mongodb://127.0.0.1:42491/policy_staging_mdb_ci'));
});

test('every application collection reference is provisioned or explicitly excluded',()=>{
  const root=new URL('../../',import.meta.url);
  const rootPath=decodeURIComponent(root.pathname);
  const files=[];
  const walk=(dir)=>{
    for(const entry of readdirSync(dir,{withFileTypes:true})){
      const path=join(dir,entry.name);
      if(entry.isDirectory()){
        if(['node_modules','.next','__pycache__','tests'].includes(entry.name))continue;
        walk(path);
      }else if(/\.(?:js|mjs|py)$/.test(entry.name))files.push(path);
    }
  };
  for(const path of ['frontend/app','frontend/lib','backend'])walk(join(rootPath,path));
  const references=new Set();
  for(const file of files){
    const source=readFileSync(file,'utf8');
    for(const match of source.matchAll(/(?:\.collection|collection)\s*\(\s*(['"])([a-z][a-z0-9_]*)\1/g))references.add(match[2]);
    for(const match of source.matchAll(/\bD\s*\[\s*(['"])([a-z][a-z0-9_]*)\1\s*\]/g))references.add(match[2]);
    const dynamic=source.match(/(?:const|let)\s+LANDING_MEDIA_SETTINGS_COLLECTION\s*=\s*(['"])([a-z][a-z0-9_]*)\1/);
    if(dynamic)references.add(dynamic[2]);
  }
  const accounted=new Set([...STAGING_COLLECTION_NAMES,...PRESERVED_NON_PROVISIONED_COLLECTIONS,...STAGING_METADATA_COLLECTIONS]);
  assert.deepEqual([...references].filter((name)=>!accounted.has(name)).sort(),[]);
  assert.deepEqual([...PRESERVED_NON_PROVISIONED_COLLECTIONS].sort(),Object.keys(STAGING_COLLECTION_EXCLUSIONS).sort());
  for(const [name,reason] of Object.entries(STAGING_COLLECTION_EXCLUSIONS)){
    assert.ok(reason.trim().length>20,`${name} needs an exclusion rationale`);
    assert.ok(references.has(name),`${name} is no longer referenced`);
  }
  assert.deepEqual([...STAGING_METADATA_COLLECTIONS],['infrastructure_checks']);
  assert.ok(!STAGING_COLLECTION_NAMES.includes('infrastructure_checks'));
  assert.ok(files.length>0&&files.some((file)=>relative(rootPath,file).startsWith('backend/')));
});

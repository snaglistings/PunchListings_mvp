import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { EventEmitter } from 'node:events';
import * as safety from '../lib/build-safety.mjs';
import * as databasePolicy from '../lib/database-config.mjs';

const build = { NODE_ENV: 'production', PUNCHLISTINGS_BUILD: '1', NEXT_RUNTIME: 'nodejs' };
const runtime = { NODE_ENV: 'production', NEXT_RUNTIME: 'nodejs', APP_ENV:'isolated',CONFIRM_ISOLATED_STAGING:'true',DB_NAME:'policy_staging_unit',MONGO_URL:'mongodb://127.0.0.1:42491/policy_staging_unit',TWILIO_MODE:'mock',SMS_LIVE_APPROVED:'false' };
const fail = () => { throw new Error('unexpected side effect'); };

// Load the actual checked-in module; substitute all external dependencies.
async function load(path, env, deps = {}, globals = {}) {
  const context = vm.createContext({
    process: { env }, console, Date, setTimeout: fail, clearTimeout: fail, ...globals,
  });
  const policy = {
    ...safety,
    isBuildPhase: () => safety.isBuildPhase(env),
    assertRuntime: operation => safety.assertRuntime(operation, env),
    shouldInitializeRuntime: () => safety.shouldInitializeRuntime(env),
    buildEnvironment: () => safety.buildEnvironment(env),
  };
  const imports = [];
  const mocks = {
    './build-safety.mjs': policy,
    './lib/build-safety.mjs': policy,
    '@/lib/build-safety.mjs': policy,
    '../lib/build-safety.mjs': policy,
    './database-config.mjs': {...databasePolicy,runtimeDatabaseConfig:()=>databasePolicy.runtimeDatabaseConfig(env)},
    './guest-lead-verification.mjs': {verifiedGuestEmail:()=>false},
    ...deps,
  };
  function resolve(spec) {
    imports.push(spec);
    const values = mocks[spec];
    if (!values) throw Error('Unexpected import: ' + spec);
    return new vm.SyntheticModule(Object.keys(values), function () {
      for (const [key, value] of Object.entries(values)) this.setExport(key, value);
    }, { context });
  }
  const file = new URL('../' + path, import.meta.url);
  const mod = new vm.SourceTextModule(await readFile(file, 'utf8'), {
    context,
    identifier: file.href,
    initializeImportMeta(meta) { meta.url = file.href; },
    async importModuleDynamically(spec) {
      const dependency = resolve(spec);
      await dependency.link(() => { throw Error('Unexpected nested dependency'); });
      await dependency.evaluate();
      return dependency;
    },
  });
  await mod.link(resolve);
  await mod.evaluate();
  return { api: mod.namespace, imports };
}

test('build child forces production, masks live database, preserves parent and other config', () => {
  const env = { NODE_ENV: 'development', MONGO_URL: 'mongodb://production.example/db', DB_NAME: 'live', OTHER: 'keep' };
  const child = safety.buildEnvironment(env);
  assert.equal(child.NODE_ENV, 'production');
  assert.equal(child.PUNCHLISTINGS_BUILD, '1');
  assert.equal(child.DB_NAME, '__punchlistings_build_blocked__');
  assert.match(child.MONGO_URL, /^mongodb:\/\/127\.0\.0\.1:1\//);
  assert.equal(child.OTHER, 'keep');
  assert.equal(env.NODE_ENV, 'development');
  assert.equal(env.DB_NAME, 'live');
});

test('production runtime is not mistaken for compilation; Next phase and Edge are covered', () => {
  assert.equal(safety.isBuildPhase(runtime), false);
  assert.equal(safety.isBuildPhase({ NEXT_PHASE: 'phase-production-build' }), true);
  assert.equal(safety.shouldInitializeRuntime(build), false);
  assert.equal(safety.shouldInitializeRuntime({ NEXT_RUNTIME: 'edge' }), false);
  assert.equal(safety.shouldInitializeRuntime(runtime), true);
  assert.throws(() => safety.assertRuntime('DB', build), /Build isolation/);
});

test('direct Next build config sets phase marker, runtime config does not', async () => {
  const source = await readFile(new URL('../next.config.js', import.meta.url), 'utf8');
  function config(phase) {
    const env = { NODE_ENV: 'production' };
    const context = { require: () => ({ join: (...a) => a.join('/') }), process: { env }, __dirname: '/frontend', module: { exports: {} } };
    vm.runInNewContext(source, context);
    context.module.exports(phase);
    return env;
  }
  assert.equal(config('phase-production-build').PUNCHLISTINGS_BUILD, '1');
  assert.equal(config('phase-production-server').PUNCHLISTINGS_BUILD, undefined);
});

test('actual MongoDB helper rejects before constructing client or creating index', async () => {
  let constructors = 0;
  const { api } = await load('lib/mongodb.js', build, {
    mongodb: { MongoClient: class { constructor() { constructors++; fail(); } } },
  }, { global: {} });
  await assert.rejects(api.getDb(), /Build isolation/);
  assert.equal(constructors, 0);
});

test('actual API database helper rejects before getDb or seedDatabase', async () => {
  const { api } = await load('lib/api-helpers.js', build, {
    './account-verification.mjs': { professionalVerification: fail },
    'next/server': { NextResponse: {} },
    '@/lib/mongodb': { getDb: fail },
    '@/lib/seed': { seedDatabase: fail },
  });
  await assert.rejects(api.db(), /Build isolation/);
});

test('migration bootstrap schedules nothing during build; runtime still schedules once', async () => {
  let scheduled = 0;
  const deps = { '@/lib/api-helpers': { db: fail }, '@/app/api/migrate/route': { runMigrations: fail } };
  const compile = await load('lib/migrate-bootstrap.js', build, deps);
  compile.api.bootMigrations();
  const server = await load('lib/migrate-bootstrap.js', runtime, deps, { setTimeout: () => { scheduled++; } });
  server.api.bootMigrations();
  server.api.bootMigrations();
  assert.equal(scheduled, 1);
});

test('worker bootstrap registers nothing during build; runtime registers all six once', async () => {
  const registered = [];
  const deps = {
    '@/lib/queue': { registerWorker: (name, fn) => { registered.push(name); assert.equal(typeof fn, 'function'); } },
    '@/lib/push-server': { deliver: fail },
    '@/lib/guarantee': { evaluateRefund: fail, computeProAbuseScore: fail, computeClientAbuseScore: fail },
    '@/lib/refund-ledger.mjs': {claimRefund:fail,refundKey:fail,refundBasis:fail},
    '@/lib/mongodb': { getDb: fail },
    uuid: { v4: fail },
  };
  const compile = await load('lib/queue-bootstrap.js', build, deps);
  compile.api.bootQueueWorkers();
  assert.equal(registered.length, 0);
  const server = await load('lib/queue-bootstrap.js', runtime, deps);
  server.api.bootQueueWorkers();
  server.api.bootQueueWorkers();
  assert.deepEqual(registered, ['push:dispatch', 'sms:dispatch', 'email:dispatch', 'guarantee:evaluate', 'guarantee:abuse-check', 'lead:score']);
});

test('queue rejects enqueue and suppresses worker registration without DB access or timers', async () => {
  const { api } = await load('lib/queue.js', build, {
    events: { EventEmitter }, uuid: { v4: fail }, '@/lib/mongodb': { getDb: fail },
  });
  const unregister = api.registerWorker('test', fail);
  assert.equal(typeof unregister, 'function');
  unregister();
  await assert.rejects(api.getQueue('test').add({}), /Build isolation/);
});

test('instrumentation imports neither runtime module during build or Edge execution', async () => {
  for (const env of [build, { NEXT_RUNTIME: 'edge' }]) {
    const { api, imports } = await load('instrumentation.js', env);
    await api.register();
    assert.deepEqual(imports, ['./lib/build-safety.mjs']);
  }
});

test('Node runtime instrumentation invokes worker and migration startup', async () => {
  const calls = [];
  const { api } = await load('instrumentation.js', runtime, {
    './lib/queue-bootstrap': { bootQueueWorkers: () => calls.push('workers') },
    './lib/migrate-bootstrap': { bootMigrations: () => calls.push('migrations') },
    './lib/referral-recovery.js': {bootReferralRecovery:()=>calls.push('referrals')},
  });
  await api.register();
  assert.deepEqual(calls, ['workers', 'migrations','referrals']);
});

test('runtime queue registration still drains pending jobs', async () => {
  let reads = 0;
  const cursor = { sort: () => cursor, limit: () => cursor, toArray: async () => [] };
  const { api } = await load('lib/queue.js', runtime, {
    events: { EventEmitter }, uuid: { v4: fail },
    '@/lib/mongodb': { getDb: async () => ({ collection: () => ({ find: () => { reads++; return cursor; } }) }) },
  });
  api.registerWorker('test', fail);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(reads, 1);
});

test('MongoDB shares concurrent initial connection and retries after failed startup', async () => {
  let constructed=0, closed=0, connects=0;
  const database={collection:()=>({createIndex:async()=>{}})};
  class MockClient {
    constructor(uri,options){constructed++;assert.equal(options.serverSelectionTimeoutMS,5000);}
    async connect(){connects++;if(connects===1)throw new Error('offline');}
    async close(){closed++;}
    db(){return database;}
  }
  const {api}=await load('lib/mongodb.js',runtime,{mongodb:{MongoClient:MockClient}},{global:{}});
  const first=await Promise.allSettled([api.getDb(),api.getDb()]);
  assert.equal(first.every(x=>x.status==='rejected'),true);
  assert.equal(constructed,1);assert.equal(closed,1);
  const [a,b]=await Promise.all([api.getDb(),api.getDb()]);
  assert.equal(a,database);assert.equal(b,database);assert.equal(constructed,2);
});


test('root layout uses offline system typography without Google font loader', async () => {
 const layout=await readFile(new URL('../app/layout.js',import.meta.url),'utf8');
 const css=await readFile(new URL('../app/globals.css',import.meta.url),'utf8');
 assert.doesNotMatch(layout,/next\/font\/google/);
 assert.match(css,/--font-outfit:[^;]*system-ui/);
 assert.match(css,/--font-ibm-plex:[^;]*system-ui/);
});

test('managed runtime rejects wrong manifest before constructing MongoClient',async()=>{const env={APP_ENV:'staging',NODE_ENV:'production',DB_NAME:'punchlistings_staging',MONGO_URL:'mongodb+srv://fixture:fixture@staging.example.mongodb.net/punchlistings_staging?retryWrites=true&w=majority&authSource=admin',DB_EXPECTED_HOST:'staging.example.mongodb.net',DB_INSTANCE_ID:'pl-staging-fixture',TWILIO_MODE:'mock',SMS_LIVE_APPROVED:'false',DB_EXPECTED_MANIFEST_HASH:'0'.repeat(64)};let calls=0;const {api}=await load('lib/mongodb.js',env,{mongodb:{MongoClient:class{constructor(){calls++;}}}},{global:{}});await assert.rejects(api.getDb(),/manifest hash/);assert.equal(calls,0);});

test('legacy destructive migrations refuse original, unknown and managed database targets',async()=>{
 const deps={'@/lib/api-helpers':{db:fail},'@/app/api/migrate/route':{runMigrations:fail}};
 for(const env of [{...runtime,APP_ENV:'development',DB_NAME:'punchlistings',MONGO_URL:'mongodb://127.0.0.1:27017'}, {...runtime,APP_ENV:undefined}, {...runtime,APP_ENV:'staging'}, {...runtime,APP_ENV:'production'}, {...runtime,CONFIRM_ISOLATED_STAGING:'false'}, {...runtime,MONGO_URL:'mongodb://remote.invalid/'+runtime.DB_NAME}, {...runtime,DB_NAME:'punchlistings'}]){
  assert.equal(safety.legacyMigrationAllowed(env),false);
  const {api}=await load('lib/migrate-bootstrap.js',env,deps);
  api.bootMigrations(); // unexpected timer or DB access fails
 }
 assert.equal(safety.legacyMigrationAllowed(runtime),true);
 assert.equal(safety.legacyMigrationAllowed(runtime,'punchlistings'),false);
 assert.equal(safety.legacyMigrationAllowed({...runtime,PUNCHLISTINGS_BUILD:'1'}),false);
});

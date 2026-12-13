import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { profilePatch, pick } from '../lib/core-integrity.mjs';
import { archivePolicy, policyView } from '../lib/legal-policies.mjs';
import * as sessionBinding from '../lib/session-record-binding.mjs';
import { normalizePhone } from '../lib/account-verification.mjs';

async function loadModule(relPath, deps, extraGlobals = {}) {
  const context = vm.createContext({ Date, Response, Buffer, URL, ...extraGlobals });
  const src = await readFile(new URL(relPath, import.meta.url), 'utf8');
  const mod = new vm.SourceTextModule(src, { context });
  await mod.link((spec) => {
    const dep = deps[spec];
    if (!dep) throw new Error(`Missing stub for ${spec}`);
    return new vm.SyntheticModule(Object.keys(dep), function () {
      for (const [k, v] of Object.entries(dep)) this.setExport(k, v);
    }, { context });
  });
  await mod.evaluate();
  return mod.namespace;
}

test('FUN-02: logout bumps tokenVersion server-side for access token and clears cookies', async () => {
  const writes = [];
  const user = { _id: 'u-db-1', id: 'user-1', role: 'client', email: 'c@staging.invalid', tokenVersion: 2 };
  const D = {
    collection: (name) => ({
      updateOne: async (q, u) => { writes.push({ name, q, u }); return { matchedCount: 1 }; },
    }),
  };
  const { POST } = await loadModule('../app/api/auth/logout/route.js', {
    '@/lib/api-helpers': { db: async () => D },
    '@/lib/document-workflow.mjs': { uniqueIdentity: async () => user },
    '@/lib/jwt': {
      clearAuthCookies: () => ['pl_access_token=; Max-Age=0', 'pl_refresh_token=; Max-Age=0'],
      extractToken: () => 'valid-access',
      verifyToken: (t) => (t === 'valid-access' ? { sub: 'user-1', type: 'access', tv: 2 } : null),
    },
    '@/lib/session-record-binding.mjs': sessionBinding,
    'next/server': { NextResponse: { json: (body, init) => Response.json(body, init) } },
  });

  const res = await POST({ headers: new Headers({ authorization: 'Bearer valid-access' }) });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.revoked, true);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].name, 'users');
  assert.equal(writes[0].q._id, 'u-db-1');
  assert.equal(writes[0].q.tokenVersion, 2);
  assert.equal(writes[0].u.$inc.tokenVersion, 1);
});

test('FUN-02: logout falls back to refresh cookie and ignores stale tokenVersion safely', async () => {
  const writes = [];
  const user = { _id: 'u-db-2', id: 'user-2', role: 'pro', email: 'p@staging.invalid', tokenVersion: 4 };
  const D = {
    collection: (name) => ({
      updateOne: async (q, u) => { writes.push({ name, q, u }); return { matchedCount: 1 }; },
    }),
  };
  const { POST } = await loadModule('../app/api/auth/logout/route.js', {
    '@/lib/api-helpers': { db: async () => D },
    '@/lib/document-workflow.mjs': { uniqueIdentity: async () => user },
    '@/lib/jwt': {
      clearAuthCookies: () => ['pl_access_token=; Max-Age=0', 'pl_refresh_token=; Max-Age=0'],
      extractToken: () => null,
      verifyToken: (t) => (t === 'good-refresh' ? { sub: 'user-2', type: 'refresh', tv: 4 } : t === 'stale-refresh' ? { sub: 'user-2', type: 'refresh', tv: 3 } : null),
    },
    '@/lib/session-record-binding.mjs': sessionBinding,
    'next/server': { NextResponse: { json: (body, init) => Response.json(body, init) } },
  });

  const resGood = await POST({ headers: new Headers({ cookie: 'pl_refresh_token=good-refresh' }) });
  assert.equal((await resGood.json()).revoked, true);
  assert.equal(writes.length, 1);

  const resStale = await POST({ headers: new Headers({ cookie: 'pl_refresh_token=stale-refresh' }) });
  assert.equal(resStale.status, 200);
  assert.equal((await resStale.json()).revoked, false);
  assert.equal(writes.length, 1);
});

test('FUN-01: admin pro approval rejects invalid status, upserts duplicate-safe notification, and writes audit log', async () => {
  const writes = [];
  const audits = [];
  const user = { _id: 'u-pro', id: 'pro-1', role: 'pro', email: 'pro@staging.invalid', status: 'pending', tokenVersion: 0 };
  const profile = { _id: 'p-pro', id: 'prof-1', userId: 'pro-1' };
  const D = {
    collection: (name) => ({
      findOne: async (q) => (q._id?.$ne ? null : name === 'users' ? user : profile),
      updateOne: async (q, u, opts) => { writes.push({ name, q, u, opts }); return { matchedCount: 1 }; },
    }),
  };
  const { PUT } = await loadModule('../app/api/admin/users/[id]/route.js', {
    '@/lib/api-helpers': { db: async () => D, json: (b, s = 200) => Response.json(b, { status: s }), stripPwd: (x) => x, homeProScore: () => 0 },
    '@/lib/rbac': { requireAdmin: async () => ({ id: 'admin-1', role: 'admin' }), requireAdminOrSubAdmin: async () => ({ id: 'admin-1', role: 'admin' }) },
    '@/lib/audit': { logAudit: async (_d, entry) => { audits.push(entry); }, ipFromReq: () => '127.0.0.1' },
    uuid: { v4: () => 'rev-123' },
    '@/lib/core-integrity.mjs': { profilePatch, pick },
    '@/lib/account-verification.mjs': { normalizePhone },
    '@/lib/mongodb': { withDatabaseTransaction: async (_D, operation) => operation({}) },
  });

  const badRes = await PUT({ json: async () => ({ status: 'bogus_status' }) }, { params: Promise.resolve({ id: 'pro-1' }) });
  assert.equal(badRes.status, 400);
  assert.equal(writes.length, 0);

  const okRes = await PUT({ json: async () => ({ status: 'active' }) }, { params: Promise.resolve({ id: 'pro-1' }) });
  assert.equal(okRes.status, 200);
  const notifWrite = writes.find((w) => w.name === 'notifications');
  assert.ok(notifWrite, 'expected durable notification upsert');
  assert.equal(notifWrite.q.dedupeKey, 'pro-approved:pro-1:rev-123');
  assert.equal(notifWrite.opts?.upsert, true);
  assert.equal(notifWrite.u.$setOnInsert.type, 'pro_approved');
  assert.equal(notifWrite.u.$setOnInsert.read, false);
  assert.equal(audits.length, 1);
  assert.equal(audits[0].action, 'pro_approved');
  assert.equal(audits[0].targetId, 'pro-1');
});

test('FUN-01: signup validates email/password bounds and records welcome_bonus ledger entry for pros', async () => {
  const inserts = [];
  const updates = [];
  const D = {
    collection: (name) => ({
      findOne: async () => null,
      insertOne: async (doc) => { inserts.push({ name, doc }); return { insertedId: 'x' }; },
      updateOne: async (q, u, opts) => { updates.push({ name, q, u, opts }); return { matchedCount: 1 }; },
    }),
  };
  const { POST } = await loadModule('../app/api/auth/signup/route.js', {
    '@/lib/referral-ledger.mjs': { redeemReferral: async () => {} },
    '@/lib/legal-policies.mjs': {
      currentPolicies: async () => [{ slug: 'terms', version: 1 }],
      acceptancePatch: (a) => (a ? { acceptedTermsVersion: 1 } : null),
      archivePolicies: async () => {},
    },
    '@/lib/api-helpers': { db: async () => D, stripPwd: (x) => x },
    bcryptjs: { default: { hashSync: () => '$2a$10$hashed' } },
    uuid: { v4: () => 'new-id-1' },
    '@/lib/zips': { ZIPS: {}, ATLANTA_CENTER: { lat: 33.75, lng: -84.39 } },
    '@/lib/jwt': {
      signAccessToken: () => 'acc',
      signRefreshToken: () => 'ref',
      buildAuthCookies: () => ['pl_access_token=acc', 'pl_refresh_token=ref'],
    },
    'next/server': { NextResponse: { json: (b, i) => Response.json(b, i) } },
  });

  const badEmail = await POST({ json: async () => ({ email: 'not-an-email', password: 'Password123!', agreements: {} }) });
  assert.equal(badEmail.status, 400);

  const longPwd = await POST({ json: async () => ({ email: 'ok@staging.invalid', password: 'a'.repeat(73), agreements: {} }) });
  assert.equal(longPwd.status, 400);

  const proRes = await POST({ json: async () => ({ email: '  PRO@staging.invalid  ', password: 'Password123!', role: 'pro', agreements: { terms: true } }) });
  assert.equal(proRes.status, 200);
  const userInsert = inserts.find((i) => i.name === 'users');
  assert.equal(userInsert.doc.email, 'pro@staging.invalid');
  const ledgerWrite = updates.find((u) => u.name === 'credits_transactions');
  assert.ok(ledgerWrite, 'expected welcome_bonus credits_transactions upsert');
  assert.equal(ledgerWrite.u.$setOnInsert.type, 'welcome_bonus');
  assert.equal(ledgerWrite.u.$setOnInsert.amount, 20);
  assert.equal(ledgerWrite.opts?.upsert, true);
});

test('signup profile write failures remove incomplete accounts and allow clean retries', async () => {
  for (const role of ['client', 'pro']) {
    const records = new Map();
    let failProfileWrite = true;
    let uuid = 0;
    const profileCollection = role === 'pro' ? 'pro_profiles' : 'client_profiles';
    const D = {
      collection(name) {
        if (!records.has(name)) records.set(name, []);
        const rows = records.get(name);
        return {
          findOne: async (query) => rows.find((row) =>
            Object.entries(query).every(([key, value]) => row[key] === value)
          ) || null,
          insertOne: async (doc) => {
            rows.push({ ...doc });
            if (name === profileCollection && failProfileWrite) {
              failProfileWrite = false;
              assert.equal(records.get('users')[0].welcomeEmailPending, false);
              throw new Error('simulated profile write acknowledgement failure');
            }
            return { insertedId: doc.id };
          },
          deleteMany: async (query) => {
            const remaining = rows.filter((row) =>
              !Object.entries(query).every(([key, value]) => row[key] === value)
            );
            records.set(name, remaining);
            return { deletedCount: rows.length - remaining.length };
          },
          deleteOne: async (query) => {
            const index = rows.findIndex((row) =>
              Object.entries(query).every(([key, value]) => row[key] === value)
            );
            if (index < 0) return { deletedCount: 0 };
            rows.splice(index, 1);
            return { deletedCount: 1 };
          },
          updateOne: async (query, update, options) => {
            let row = rows.find((item) =>
              Object.entries(query).every(([key, value]) => item[key] === value)
            );
            if (!row && options?.upsert) {
              row = { ...query, ...update.$setOnInsert };
              rows.push(row);
            }
            if (row && update.$set) Object.assign(row, update.$set);
            return { matchedCount: row ? 1 : 0, upsertedCount: row ? 1 : 0 };
          },
        };
      },
    };
    const { POST } = await loadModule('../app/api/auth/signup/route.js', {
      '@/lib/referral-ledger.mjs': { redeemReferral: async () => {} },
      '@/lib/legal-policies.mjs': {
        currentPolicies: async () => [{ slug: 'terms', version: 1 }],
        acceptancePatch: (agreements) => agreements ? { acceptedTermsVersion: 1 } : null,
        archivePolicies: async () => {},
      },
      '@/lib/api-helpers': { db: async () => D, stripPwd: (user) => user },
      bcryptjs: { default: { hashSync: () => '$2a$10$hashed' } },
      uuid: { v4: () => `signup-retry-${++uuid}` },
      '@/lib/zips': { ZIPS: {}, ATLANTA_CENTER: { lat: 33.75, lng: -84.39 } },
      '@/lib/jwt': {
        signAccessToken: () => 'acc',
        signRefreshToken: () => 'ref',
        buildAuthCookies: () => [],
      },
      'next/server': { NextResponse: { json: (body, init) => Response.json(body, init) } },
    });
    const body = {
      email: `${role}@staging.invalid`,
      password: 'Password123!',
      role,
      agreements: { terms: 1 },
    };
    const request = () => ({ json: async () => body });
    assert.equal((await POST(request())).status, 500);
    assert.equal(records.get('users').length, 0);
    assert.equal(records.get(profileCollection).length, 0);
    const retried = await POST(request());
    assert.equal(retried.status, 200);
    assert.equal(records.get('users').length, 1);
    assert.equal(records.get(profileCollection).length, 1);
    assert.equal(records.get('users')[0].welcomeEmailPending, true);
    assert.equal(records.get('credits_transactions')?.length || 0, role === 'pro' ? 1 : 0);
  }
});

test('signup journals profile and user cleanup failures and retries them before allowing signup', async () => {
  for (const failedCleanup of ['profile', 'user']) {
    const records = new Map();
    let failProfileWrite = true;
    let failCleanupOnce = true;
    let uuid = 0;
    const profileCollection = 'client_profiles';
    const D = {
      collection(name) {
        if (!records.has(name)) records.set(name, []);
        const rows = records.get(name);
        return {
          findOne: async (query) => rows.find((row) =>
            Object.entries(query).every(([key, value]) => row[key] === value)
          ) || null,
          insertOne: async (doc) => {
            rows.push({ ...doc });
            if (name === profileCollection && failProfileWrite) {
              failProfileWrite = false;
              throw new Error('original profile write failure');
            }
            return { insertedId: doc.id };
          },
          deleteMany: async (query) => {
            if (name === profileCollection && failedCleanup === 'profile' && failCleanupOnce) {
              failCleanupOnce = false;
              throw new Error('simulated profile cleanup failure');
            }
            const remaining = rows.filter((row) =>
              !Object.entries(query).every(([key, value]) => row[key] === value)
            );
            records.set(name, remaining);
            return { deletedCount: rows.length - remaining.length };
          },
          deleteOne: async (query) => {
            if (name === 'users' && failedCleanup === 'user' && failCleanupOnce) {
              failCleanupOnce = false;
              throw new Error('simulated user cleanup failure');
            }
            const index = rows.findIndex((row) =>
              Object.entries(query).every(([key, value]) => row[key] === value)
            );
            if (index < 0) return { deletedCount: 0 };
            rows.splice(index, 1);
            return { deletedCount: 1 };
          },
          updateOne: async (query, update, options) => {
            let row = rows.find((item) =>
              Object.entries(query).every(([key, value]) => item[key] === value)
            );
            if (!row && options?.upsert) {
              row = { ...query };
              rows.push(row);
            }
            if (row && update.$set) Object.assign(row, update.$set);
            return { matchedCount: row ? 1 : 0, upsertedCount: row ? 1 : 0 };
          },
        };
      },
    };
    const { POST } = await loadModule('../app/api/auth/signup/route.js', {
      '@/lib/referral-ledger.mjs': { redeemReferral: async () => {} },
      '@/lib/legal-policies.mjs': {
        currentPolicies: async () => [{ slug: 'terms', version: 1 }],
        acceptancePatch: (agreements) => agreements ? { acceptedTermsVersion: 1 } : null,
        archivePolicies: async () => {},
      },
      '@/lib/api-helpers': { db: async () => D, stripPwd: (user) => user },
      bcryptjs: { default: { hashSync: () => '$2a$10$hashed' } },
      uuid: { v4: () => `signup-cleanup-${++uuid}` },
      '@/lib/zips': { ZIPS: {}, ATLANTA_CENTER: { lat: 33.75, lng: -84.39 } },
      '@/lib/jwt': {
        signAccessToken: () => 'acc',
        signRefreshToken: () => 'ref',
        buildAuthCookies: () => [],
      },
      'next/server': { NextResponse: { json: (body, init) => Response.json(body, init) } },
    });
    const body = {
      email: `${failedCleanup}@staging.invalid`,
      password: 'Password123!',
      role: 'client',
      agreements: { terms: 1 },
    };
    const request = () => ({ json: async () => body });

    assert.equal((await POST(request())).status, 500,
      'cleanup failures must not replace the original signup failure');
    const cleanup = records.get('signup_cleanup')?.[0];
    assert.ok(cleanup, 'failed cleanup must leave a durable recovery record');
    assert.equal(cleanup.status, 'pending');
    assert.equal(cleanup.pending[failedCleanup], true);
    assert.equal(records.get('users').length, 1,
      'user remains until every dependent cleanup operation succeeds');

    const retried = await POST(request());
    assert.equal(retried.status, 200, 'the next same-email signup should recover and continue');
    assert.equal(records.get('users').length, 1, 'only the retried account should remain');
    assert.equal(records.get(profileCollection).length, 1);
    assert.equal(records.get('signup_cleanup').length, 0,
      'successful recovery should remove its journal entry');
  }
});

test('professional signup removes partial welcome credits and keeps welcome email disabled after ledger failure', async () => {
  const records = new Map();
  let failLedgerWrite = true;
  let uuid = 0;
  let welcomeEmailActivations = 0;
  const D = {
    collection(name) {
      if (!records.has(name)) records.set(name, []);
      const rows = records.get(name);
      return {
        findOne: async (query) => rows.find((row) =>
          Object.entries(query).every(([key, value]) => row[key] === value)
        ) || null,
        insertOne: async (doc) => { rows.push({ ...doc }); return { insertedId: doc.id }; },
        deleteMany: async (query) => {
          const remaining = rows.filter((row) =>
            !Object.entries(query).every(([key, value]) => row[key] === value)
          );
          records.set(name, remaining);
          return { deletedCount: rows.length - remaining.length };
        },
        deleteOne: async (query) => {
          const index = rows.findIndex((row) =>
            Object.entries(query).every(([key, value]) => row[key] === value)
          );
          if (index < 0) return { deletedCount: 0 };
          rows.splice(index, 1);
          return { deletedCount: 1 };
        },
        updateOne: async (query, update, options) => {
          let row = rows.find((item) =>
            Object.entries(query).every(([key, value]) => item[key] === value)
          );
          if (!row && options?.upsert) {
            row = { ...query, ...update.$setOnInsert };
            rows.push(row);
          }
          if (row && update.$set) {
            Object.assign(row, update.$set);
            if (name === 'users' && update.$set.welcomeEmailPending) welcomeEmailActivations++;
          }
          if (name === 'credits_transactions' && failLedgerWrite) {
            failLedgerWrite = false;
            assert.equal(records.get('users')[0].welcomeEmailPending, false);
            throw new Error('simulated welcome-credit ledger acknowledgement failure');
          }
          return { matchedCount: row ? 1 : 0, upsertedCount: row ? 1 : 0 };
        },
      };
    },
  };
  const { POST } = await loadModule('../app/api/auth/signup/route.js', {
    '@/lib/referral-ledger.mjs': { redeemReferral: async () => {} },
    '@/lib/legal-policies.mjs': {
      currentPolicies: async () => [{ slug: 'terms', version: 1 }],
      acceptancePatch: (agreements) => agreements ? { acceptedTermsVersion: 1 } : null,
      archivePolicies: async () => {},
    },
    '@/lib/api-helpers': { db: async () => D, stripPwd: (user) => user },
    bcryptjs: { default: { hashSync: () => '$2a$10$hashed' } },
    uuid: { v4: () => `signup-ledger-${++uuid}` },
    '@/lib/zips': { ZIPS: {}, ATLANTA_CENTER: { lat: 33.75, lng: -84.39 } },
    '@/lib/jwt': {
      signAccessToken: () => 'acc',
      signRefreshToken: () => 'ref',
      buildAuthCookies: () => [],
    },
    'next/server': { NextResponse: { json: (body, init) => Response.json(body, init) } },
  });
  const body = {
    email: 'ledger-retry@staging.invalid',
    password: 'Password123!',
    role: 'pro',
    agreements: { terms: 1 },
  };
  const request = () => ({ json: async () => body });

  assert.equal((await POST(request())).status, 500);
  assert.equal(records.get('users').length, 0);
  assert.equal(records.get('pro_profiles').length, 0);
  assert.equal(records.get('credits_transactions').length, 0);
  assert.equal(welcomeEmailActivations, 0, 'a failed signup must not enqueue a welcome message');

  const retried = await POST(request());
  assert.equal(retried.status, 200);
  assert.equal(records.get('users').length, 1);
  assert.equal(records.get('pro_profiles').length, 1);
  assert.equal(records.get('credits_transactions').length, 1);
  assert.equal(records.get('users')[0].welcomeEmailPending, true);
  assert.equal(welcomeEmailActivations, 1, 'the successful retry must enqueue one welcome message');
});

test('FUN-01: archivePolicy includes required id field matching policy_versions schema validator', async () => {
  const writes = [];
  const D = {
    collection: (name) => ({
      updateOne: async (q, u, opts) => { writes.push({ name, q, u, opts }); return { matchedCount: 1 }; },
    }),
  };
  const p = policyView('terms', null);
  await archivePolicy(D, p);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].name, 'policy_versions');
  assert.equal(writes[0].q._id, p.version);
  assert.equal(writes[0].u.$setOnInsert.id, p.version);
  assert.equal(writes[0].u.$setOnInsert.version, p.version);
  assert.equal(Object.hasOwn(writes[0].u.$setOnInsert, 'updatedAt'), false);
});

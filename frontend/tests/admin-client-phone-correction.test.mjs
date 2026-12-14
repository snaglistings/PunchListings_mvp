import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { logAudit, ipFromReq } from '../lib/audit.js';
import { normalizePhone } from '../lib/account-verification.mjs';
import { pick, profilePatch } from '../lib/core-integrity.mjs';

function fixture({
  role = 'admin',
  user: userOverrides = {},
  profile: profileOverrides = {},
  duplicateUser = false,
  duplicateProfile = false,
  conflictingVerifiedPhone = false,
  staleUserWrite = false,
  staleProfileWrite = false,
  auditFailure = false,
} = {}) {
  const user = {
    _id: 'user-document',
    id: 'client-1',
    role: 'client',
    email: 'client@example.test',
    phone: '+14045550100',
    tokenVersion: 4,
    updatedAt: new Date('2026-12-12T12:00:00.000Z'),
    verifiedPhone: true,
    verifiedPhoneAt: new Date('2026-12-11T12:00:00.000Z'),
    verifiedPhoneDestination: '+14045550100',
    ...userOverrides,
  };
  const profile = profileOverrides === null ? null : {
    _id: 'profile-document',
    id: 'client-profile-1',
    userId: 'client-1',
    phone: '+16785550100',
    updatedAt: new Date('2026-12-12T12:00:00.000Z'),
    verifiedPhone: true,
    verifiedPhoneAt: new Date('2026-12-11T12:00:00.000Z'),
    verifiedPhoneDestination: '+16785550100',
    ...profileOverrides,
  };
  const state = { user, profile, audits: [] };
  const writes = [];
  let transactions = 0;
  const copy = (value) => structuredClone(value);

  const matchesValue = (record, filter, field) => {
    if (!Object.hasOwn(filter, field)) return true;
    const expected = filter[field];
    if (expected && typeof expected === 'object' && '$exists' in expected) {
      return Object.hasOwn(record, field) === expected.$exists;
    }
    if (expected && typeof expected === 'object' && expected.$type === 10) {
      return record[field] === null;
    }
    const actual = record[field];
    return actual instanceof Date && expected instanceof Date
      ? actual.getTime() === expected.getTime()
      : actual === expected;
  };

  const D = {
    collection(name) {
      return {
        findOne: async (filter) => {
          if (name === 'users') {
            if (filter.verifiedPhoneDestination) {
              return conflictingVerifiedPhone ? { _id: 'another-verified-account' } : null;
            }
            if (filter._id?.$ne) return duplicateUser ? { _id: 'duplicate-user' } : null;
            return filter.id === state.user.id ? copy(state.user) : null;
          }
          if (name === 'client_profiles') {
            if (filter.$or) return duplicateProfile ? { _id: 'duplicate-profile' } : null;
            return state.profile && filter.userId === state.profile.userId ? copy(state.profile) : null;
          }
          return null;
        },
        updateOne: async (filter, update, options) => {
          assert.ok(options?.session, `${name} update must use the transaction`);
          const record = name === 'users' ? state.user : state.profile;
          writes.push({ name, filter: copy(filter), update: copy(update), session: options.session });
          if ((name === 'users' && staleUserWrite) || (name === 'client_profiles' && staleProfileWrite)) {
            return { matchedCount: 0 };
          }
          if (filter._id !== record._id || filter.id !== (name === 'users' ? record.id : record.id)) {
            return { matchedCount: 0 };
          }
          if (!matchesValue(record, filter, 'phone') || !matchesValue(record, filter, 'updatedAt')) {
            return { matchedCount: 0 };
          }
          if (name === 'users' && (!matchesValue(record, filter, 'role') || !matchesValue(record, filter, 'tokenVersion'))) {
            return { matchedCount: 0 };
          }
          Object.assign(record, copy(update.$set));
          if (update.$inc) {
            for (const [key, amount] of Object.entries(update.$inc)) record[key] = (record[key] || 0) + amount;
          }
          return { matchedCount: 1 };
        },
        insertOne: async (document, options) => {
          assert.ok(options?.session, 'audit record must use the transaction');
          writes.push({ name, document: copy(document), session: options.session });
          if (auditFailure) throw new Error('synthetic audit storage outage');
          state.audits.push(copy(document));
          return { insertedId: document.id };
        },
      };
    },
  };

  const actor = { id: 'admin-actor', role };
  const deps = {
    '@/lib/api-helpers': {
      db: async () => D,
      json: (body, status = 200) => Response.json(body, { status }),
      stripPwd: (value) => value,
      homeProScore: () => 0,
    },
    '@/lib/rbac': {
      requireAdmin: async () => role === 'admin' ? actor : null,
      requireAdminOrSubAdmin: async () => ['admin', 'subAdmin'].includes(role) ? actor : null,
    },
    '@/lib/audit': { logAudit, ipFromReq },
    uuid: { v4: () => 'unused-put-uuid' },
    '@/lib/core-integrity.mjs': { profilePatch, pick },
    '@/lib/account-verification.mjs': { normalizePhone },
    '@/lib/mongodb': {
      withDatabaseTransaction: async (_database, operation) => {
        transactions++;
        const snapshot = copy(state);
        const session = { id: `transaction-${transactions}` };
        try {
          return await operation(session);
        } catch (error) {
          state.user = snapshot.user;
          state.profile = snapshot.profile;
          state.audits = snapshot.audits;
          throw error;
        }
      },
    },
  };
  const context = vm.createContext({ Date, Response, URL, structuredClone });
  return readFile(new URL('../app/api/admin/users/[id]/route.js', import.meta.url), 'utf8')
    .then(async (source) => {
      const module = new vm.SourceTextModule(source, { context });
      await module.link((specifier) => new vm.SyntheticModule(
        Object.keys(deps[specifier]),
        function setExports() {
          for (const [key, value] of Object.entries(deps[specifier])) this.setExport(key, value);
        },
        { context },
      ));
      await module.evaluate();
      return {
        PATCH: module.namespace.PATCH,
        state,
        writes,
        transactions: () => transactions,
      };
    });
}

const request = (body) => ({
  json: async () => body,
  headers: new Headers({
    'x-forwarded-for': '203.0.113.10',
    'user-agent': 'phone-correction-test',
  }),
});
const params = { params: Promise.resolve({ id: 'client-1' }) };
const correction = (phone = '+14705550100', identityConfirmed = true) => ({
  action: 'correct-client-phone',
  phone,
  identityConfirmed,
});

test('only full admins can start an explicitly confirmed phone correction', async () => {
  for (const role of ['subAdmin', 'moderator', 'client']) {
    const f = await fixture({ role });
    const response = await f.PATCH(request(correction()), params);
    assert.equal(response.status, 403, role);
    assert.equal(f.transactions(), 0, role);
    assert.equal(f.writes.length, 0, role);
  }

  const f = await fixture();
  assert.equal((await f.PATCH(request(correction('+14705550100', false)), params)).status, 400);
  assert.equal((await f.PATCH(request({ ...correction(), extra: true }), params)).status, 400);
  assert.equal((await f.PATCH(request(correction('not-a-phone')), params)).status, 400);
  assert.equal(f.transactions(), 0);
  assert.equal(f.writes.length, 0);
});

test('correction updates both records, resets affected verification, increments sessions and audits without numbers', async () => {
  const f = await fixture();
  const response = await f.PATCH(request(correction()), params);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.deepEqual(result, {
    ok: true,
    clientId: 'client-1',
    accountVerificationReset: true,
    profileVerificationReset: true,
  });
  assert.equal(f.state.user.phone, '+14705550100');
  assert.equal(f.state.profile.phone, '+14705550100');
  assert.equal(f.state.user.verifiedPhone, false);
  assert.equal(f.state.user.verifiedPhoneAt, null);
  assert.equal(f.state.user.verifiedPhoneDestination, null);
  assert.equal(f.state.user.tokenVersion, 5);
  assert.equal(f.state.profile.verifiedPhone, false);
  assert.equal(f.state.profile.verifiedPhoneAt, null);
  assert.equal(f.state.profile.verifiedPhoneDestination, null);
  assert.equal(f.state.audits.length, 1);
  const audit = f.state.audits[0];
  assert.equal(audit.action, 'client.phone.corrected');
  assert.deepEqual(audit.target, { type: 'client', id: 'client-1' });
  assert.equal(audit.actorId, 'admin-actor');
  assert.equal(audit.actorRole, 'admin');
  assert.equal(audit.after.recordsAligned, true);
  assert.doesNotMatch(JSON.stringify(audit), /14045550100|16785550100|14705550100/);
  assert.equal(new Set(f.writes.map((write) => write.session)).size, 1);
});

test('an unchanged verified account keeps its verification when only the stale profile phone changes', async () => {
  const f = await fixture();
  const response = await f.PATCH(request(correction('+14045550100')), params);
  assert.equal(response.status, 200);
  assert.equal(f.state.user.phone, '+14045550100');
  assert.equal(f.state.user.verifiedPhone, true);
  assert.equal(f.state.user.tokenVersion, 4);
  assert.equal(f.state.profile.phone, '+14045550100');
  assert.equal(f.state.profile.verifiedPhone, false);
  assert.deepEqual(f.state.audits[0].after, {
    recordsAligned: true,
    accountVerificationReset: false,
    profileVerificationReset: true,
  });
});

test('ambiguous, missing, non-client, or already-aligned records fail without writes', async () => {
  for (const options of [
    { duplicateUser: true },
    { duplicateProfile: true },
    { profile: null },
    { user: { role: 'pro' } },
    { profile: { phone: '+14045550100' } },
  ]) {
    const f = await fixture(options);
    const response = await f.PATCH(request(correction()), params);
    assert.ok([404, 409].includes(response.status));
    assert.equal(f.writes.length, 0);
    assert.equal(f.state.audits.length, 0);
  }
});

test('a phone already verified on another account is rejected without changing either record', async () => {
  const f = await fixture({ conflictingVerifiedPhone: true });
  const beforeUser = structuredClone(f.state.user);
  const beforeProfile = structuredClone(f.state.profile);
  const response = await f.PATCH(request(correction()), params);
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), {
    error: 'Phone number is already verified on another account',
  });
  assert.deepEqual(f.state.user, beforeUser);
  assert.deepEqual(f.state.profile, beforeProfile);
  assert.equal(f.writes.length, 0);
  assert.equal(f.state.audits.length, 0);
});

test('stale account/profile writes abort the transaction before audit or partial changes', async () => {
  for (const options of [{ staleUserWrite: true }, { staleProfileWrite: true }]) {
    const f = await fixture(options);
    const beforeUser = structuredClone(f.state.user);
    const beforeProfile = structuredClone(f.state.profile);
    const response = await f.PATCH(request(correction()), params);
    assert.equal(response.status, 409);
    assert.deepEqual(f.state.user, beforeUser);
    assert.deepEqual(f.state.profile, beforeProfile);
    assert.equal(f.state.audits.length, 0);
  }
});

test('audit failure rolls back both phone records', async () => {
  const f = await fixture({ auditFailure: true });
  const beforeUser = structuredClone(f.state.user);
  const beforeProfile = structuredClone(f.state.profile);
  const response = await f.PATCH(request(correction()), params);
  assert.equal(response.status, 503);
  assert.deepEqual(f.state.user, beforeUser);
  assert.deepEqual(f.state.profile, beforeProfile);
  assert.equal(f.state.audits.length, 0);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { normalizePhone } from '../lib/account-verification.mjs';

async function fixture({ role = 'admin', users = [], profiles = [] } = {}) {
  const queries = [];
  let writes = 0;
  const D = {
    collection(name) {
      return {
        find(filter, options) {
          queries.push({ name, filter, projection: options?.projection });
          let rows = name === 'users'
            ? users.filter((user) => user.role === filter.role
              && typeof user.id === 'string'
              && user.id !== ''
              && (!filter.id.$gt || user.id > filter.id.$gt))
            : profiles.filter((profile) => filter.userId.$in.includes(profile.userId));
          return {
            sort() {
              rows = [...rows].sort((a, b) => a.id.localeCompare(b.id));
              return this;
            },
            limit(value) {
              rows = rows.slice(0, value);
              return this;
            },
            toArray: async () => rows,
          };
        },
        updateOne: async () => { writes++; return { matchedCount: 1 }; },
      };
    },
  };
  const deps = {
    '@/lib/api-helpers': {
      db: async () => D,
      json: (body, status = 200) => Response.json(body, { status }),
      stripPwd: (value) => value,
    },
    '@/lib/rbac': {
      requireAdmin: async () => role === 'admin' ? { id: 'admin-actor', role } : null,
      requireAdminOrSubAdmin: async () => ['admin', 'subAdmin'].includes(role) ? { id: 'admin-actor', role } : null,
    },
    '@/lib/account-verification.mjs': { normalizePhone },
    '@/lib/legal-policies.mjs': {
      currentPolicies: async () => [],
      acceptanceStatus: () => [],
    },
  };
  const context = vm.createContext({ URL, Response });
  const module = new vm.SourceTextModule(
    await readFile(new URL('../app/api/admin/users/route.js', import.meta.url), 'utf8'),
    { context },
  );
  await module.link((specifier) => new vm.SyntheticModule(
    Object.keys(deps[specifier]),
    function setExports() {
      for (const [key, value] of Object.entries(deps[specifier])) this.setExport(key, value);
    },
    { context },
  ));
  await module.evaluate();
  return {
    GET: module.namespace.GET,
    queries,
    writes: () => writes,
  };
}

const request = (query) => ({ url: `https://app.test/api/admin/users?${query}` });

const users = [
  { id: 'client-01', role: 'client', name: 'Alpha Client', email: 'alpha@example.test', phone: '+1 415-555-0100' },
  { id: 'client-02', role: 'client', name: 'Beta Client', email: 'beta@example.test', phone: '415-555-0101' },
  { id: 'client-03', role: 'client', name: 'Gamma Client', email: 'gamma@example.test', phone: '' },
  { id: 'client-04', role: 'client', name: 'Delta Client', email: 'delta@example.test', phone: '(415) 555-0104' },
  { id: 'pro-01', role: 'pro', name: 'Professional', email: 'pro@example.test', phone: '+14155550199' },
];

const profiles = [
  { userId: 'client-01', phone: '+14155550111' },
  { userId: 'client-02', phone: '+1 (415) 555-0101' },
  { userId: 'client-03', phone: '+14155550103' },
  { userId: 'client-04', phone: '4155550104' },
  { userId: 'pro-01', phone: '+14155550122' },
];

test('admin-only phone diagnostic paginates, normalizes, redacts numbers and performs no writes', async () => {
  const f = await fixture({ users, profiles });
  const firstResponse = await f.GET(request('diagnostics=phone-mismatches&limit=2'));
  assert.equal(firstResponse.status, 200);
  assert.equal(firstResponse.headers.get('cache-control'), 'no-store');
  const first = await firstResponse.json();
  assert.equal(first.readOnly, true);
  assert.equal(first.scanned, 2);
  assert.equal(first.mismatchCount, 1);
  assert.equal(first.mismatches[0].clientId, 'client-01');
  assert.equal(first.mismatches[0].mismatchType, 'different');
  assert.deepEqual(Object.keys(first.mismatches[0]).sort(), ['clientId', 'email', 'mismatchType', 'name']);
  assert.equal(first.hasMore, true);
  assert.equal(first.nextAfter, 'client-02');

  const secondResponse = await f.GET(request(`diagnostics=phone-mismatches&limit=2&after=${first.nextAfter}`));
  assert.equal(secondResponse.status, 200);
  const second = await secondResponse.json();
  assert.equal(second.status, undefined);
  assert.equal(second.scanned, 2);
  assert.deepEqual(second.mismatches.map((item) => [item.clientId, item.mismatchType]), [
    ['client-03', 'profile_only'],
  ]);
  assert.equal(second.hasMore, false);
  assert.equal(first.mismatches.some((item) => item.clientId === 'client-02' || item.clientId === 'client-04'), false);

  const output = JSON.stringify([first, second]);
  for (const phone of ['+1 415-555-0100', '+14155550111', '415-555-0101', '+1 (415) 555-0101', '+14155550103']) {
    assert.equal(output.includes(phone), false, `diagnostic must not return ${phone}`);
  }
  assert.equal(f.writes(), 0);
  assert.deepEqual([...new Set(f.queries.map((query) => query.name))].sort(), ['client_profiles', 'users']);
});

test('subadmins and other roles cannot run the phone diagnostic or read its collections', async () => {
  for (const role of ['subAdmin', 'moderator', 'client']) {
    const f = await fixture({ role, users, profiles });
    const response = await f.GET(request('diagnostics=phone-mismatches'));
    assert.equal(response.status, 403, role);
    assert.equal((await f.GET(request('diagnostics=unknown'))).status, 403, role);
    assert.equal(f.queries.length, 0, role);
    assert.equal(f.writes(), 0, role);
  }
});

test('diagnostic validates page size, cursor and mode before scanning', async () => {
  const f = await fixture({ users, profiles });
  for (const query of [
    'diagnostics=unknown',
    'diagnostics=phone-mismatches&limit=0',
    'diagnostics=phone-mismatches&limit=251',
    `diagnostics=phone-mismatches&after=${'x'.repeat(129)}`,
  ]) {
    assert.equal((await f.GET(request(query))).status, 400, query);
  }
  assert.equal(f.queries.length, 0);
});

test('ambiguous client profile matches are counted and skipped', async () => {
  const f = await fixture({
    users: [users[0]],
    profiles: [profiles[0], { ...profiles[0], phone: '+14155550112' }],
  });
  const response = await f.GET(request('diagnostics=phone-mismatches'));
  assert.equal(response.status, 200);
  const report = await response.json();
  assert.equal(report.ambiguousProfileCount, 1);
  assert.equal(report.mismatchCount, 0);
  assert.deepEqual(report.mismatches, []);
  assert.equal(f.writes(), 0);
});

test('page boundary does not split duplicate account IDs', async () => {
  const f = await fixture({
    users: [{ ...users[0] }, { ...users[0], name: 'Duplicate account' }],
    profiles: [profiles[0]],
  });
  const response = await f.GET(request('diagnostics=phone-mismatches&limit=1'));
  assert.equal(response.status, 409);
  assert.equal(f.queries.length, 1);
  assert.equal(f.writes(), 0);
});

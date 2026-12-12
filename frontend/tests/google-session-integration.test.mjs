// Uses synthetic JWT material only; no database, provider, or application secrets.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { validSessionRecord, validSessionVersion } from '../lib/session-record-binding.mjs';

process.env.JWT_SECRET = randomBytes(32).toString('hex');
process.env.NODE_ENV = 'production';
const jwt = await import('../lib/jwt.js');

function fixture() {
  let user = {
    _id: 'account-document-a',
    id: 'account-a',
    role: 'client',
    email: 'fixture@example.invalid',
    status: 'active',
    tokenVersion: 4,
  };
  const D = {
    collection: (name) => {
      assert.equal(name, 'users');
      return {
        findOne: async (query) => {
          if (query.id !== user.id || query._id?.$ne === user._id) return null;
          return { ...user };
        },
      };
    },
  };
  return { D, get: () => user, replace: (next) => { user = next; } };
}

async function loadRefreshRoute(F) {
  const context = vm.createContext({ Response });
  const modules = {
    '@/lib/api-helpers': { db: async () => F.D },
    '@/lib/document-workflow.mjs': {
      uniqueIdentity: async (_D, name, field, id) =>
        name === 'users' && field === 'id' && F.get()?.id === id ? F.get() : null,
    },
    '@/lib/session-record-binding.mjs': { validSessionRecord, validSessionVersion },
    '@/lib/jwt': {
      verifyToken: jwt.verifyToken,
      signAccessToken: jwt.signAccessToken,
      signRefreshToken: jwt.signRefreshToken,
      buildAuthCookies: jwt.buildAuthCookies,
    },
    'next/server': { NextResponse: { json: (body, options) => Response.json(body, options) } },
  };
  const source = await readFile(new URL('../app/api/auth/refresh/route.js', import.meta.url), 'utf8');
  const module = new vm.SourceTextModule(source, { context });
  await module.link((specifier) => {
    const exports = modules[specifier];
    assert.ok(exports, `unexpected route import ${specifier}`);
    return new vm.SyntheticModule(Object.keys(exports), function setExports() {
      for (const [key, value] of Object.entries(exports)) this.setExport(key, value);
    }, { context });
  });
  await module.evaluate();
  return module.namespace.POST;
}

const request = (cookie) => new Request('https://example.invalid/api/auth/refresh', {
  method: 'POST', headers: { cookie },
});

test('federated access and refresh JWTs bind to the exact account document', async () => {
  const F = fixture();
  const user = F.get();
  const accessToken = jwt.signAccessToken(user, { bindRecord: true });
  const refreshToken = jwt.signRefreshToken(user, { bindRecord: true });
  const access = jwt.verifyToken(accessToken);
  const refresh = jwt.verifyToken(refreshToken);
  assert.equal(access.record, 'string:account-document-a');
  assert.equal(refresh.record, 'string:account-document-a');
  assert.equal(validSessionVersion(access, user), true);
  assert.equal(validSessionRecord(access, user), true);
  assert.equal((await jwt.getSessionUser(request(`pl_access_token=${accessToken}`), F.D)).id, user.id);
  assert.equal(await jwt.getSessionUser(request(`pl_refresh_token=${refreshToken}`), F.D), null);
  F.replace({ ...user, _id: 'replacement-document' });
  assert.equal(await jwt.getSessionUser(request(`pl_access_token=${accessToken}`), F.D), null);
});

test('refresh preserves record binding and rejects replaced, suspended, or revoked accounts', async () => {
  const F = fixture();
  const user = F.get();
  const refreshToken = jwt.signRefreshToken(user, { bindRecord: true });
  const post = await loadRefreshRoute(F);
  const response = await post(request(`pl_refresh_token=${refreshToken}`));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(jwt.verifyToken((await response.json()).token).record, 'string:account-document-a');

  for (const changed of [
    { ...user, _id: 'replacement-document' },
    { ...user, tokenVersion: 5 },
    { ...user, status: 'suspended' },
    { ...user, role: 'pro' },
    { ...user, email: 'changed@example.invalid' },
  ]) {
    F.replace(changed);
    assert.equal((await post(request(`pl_refresh_token=${refreshToken}`))).status, 401);
  }
  F.replace(user);
  assert.equal((await post(request(`pl_refresh_token=${jwt.signAccessToken(user)}`))).status, 401);
  assert.equal((await post(request(`pl_refresh_token=${jwt.signRefreshToken(user)}`))).status, 200);
});

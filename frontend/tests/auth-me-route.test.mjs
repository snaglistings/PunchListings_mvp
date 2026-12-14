import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

async function loadGet({ dbError = null, user = null } = {}) {
  const dependencies = {
    '@/lib/account-verification.mjs': { professionalVerification: (profile) => profile },
    '@/lib/api-helpers': {
      db: async () => {
        if (dbError) throw dbError;
        return { collection: () => ({ findOne: async () => null }) };
      },
      stripPwd: (value) => value,
    },
    '@/lib/jwt': { getSessionUser: async () => user },
    '@/lib/mongodb': {
      isDatabaseUnavailable: (error) => [
        'MongoServerSelectionError',
        'MongoNetworkError',
        'MongoNetworkTimeoutError',
        'MongoWaitQueueTimeoutError',
      ].includes(error?.name),
    },
    'next/server': { NextResponse: { json: (body, options) => Response.json(body, options) } },
  };
  const context = vm.createContext({ Response });
  const source = await readFile(new URL('../app/api/auth/me/route.js', import.meta.url), 'utf8');
  const module = new vm.SourceTextModule(source, { context });
  await module.link((specifier) => new vm.SyntheticModule(
    Object.keys(dependencies[specifier]),
    function setExports() {
      for (const [name, value] of Object.entries(dependencies[specifier])) {
        this.setExport(name, value);
      }
    },
    { context },
  ));
  await module.evaluate();
  return module.namespace.GET;
}

test('session lookup reports database unavailability as retryable 503 without details', async () => {
  const GET = await loadGet({ dbError: { name: 'MongoServerSelectionError', message: 'private details' } });
  const response = await GET(new Request('http://localhost/api/auth/me'));
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: 'Authentication check failed' });
});

test('session lookup preserves 401 and unexpected 500 semantics', async () => {
  const unauthorized = await (await loadGet())(new Request('http://localhost/api/auth/me'));
  assert.equal(unauthorized.status, 401);

  const failed = await (await loadGet({ dbError: new Error('unexpected') }))(
    new Request('http://localhost/api/auth/me'),
  );
  assert.equal(failed.status, 500);
  assert.deepEqual(await failed.json(), { error: 'Authentication check failed' });
});

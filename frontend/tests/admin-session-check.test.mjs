import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ADMIN_SESSION_TIMEOUT_MS,
  checkAdminSession,
} from '../lib/admin-session-check.mjs';

const response = (status, body = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});

test('admin session check accepts only supported admin roles', async () => {
  for (const role of ['admin', 'subAdmin', 'moderator']) {
    const user = { id: `user-${role}`, role };
    const result = await checkAdminSession(async (url, options) => {
      assert.equal(url, '/api/auth/me');
      assert.equal(options.cache, 'no-store');
      assert.ok(options.signal instanceof AbortSignal);
      return response(200, { user });
    });
    assert.deepEqual(result, { kind: 'authenticated', user });
  }
  assert.deepEqual(
    await checkAdminSession(async () => response(200, { user: { role: 'client' } })),
    { kind: 'unauthenticated' },
  );
});

test('only explicit authentication denials are treated as signed out', async () => {
  for (const status of [401, 403]) {
    assert.deepEqual(
      await checkAdminSession(async () => response(status)),
      { kind: 'unauthenticated' },
    );
  }
  for (const status of [500, 503]) {
    assert.deepEqual(
      await checkAdminSession(async () => response(status)),
      { kind: 'unavailable' },
    );
  }
});

test('network errors, malformed responses, and timeouts stay retryable', async () => {
  assert.deepEqual(
    await checkAdminSession(async () => { throw new Error('offline'); }),
    { kind: 'unavailable' },
  );
  assert.deepEqual(
    await checkAdminSession(async () => ({ ok: true, status: 200, json: async () => { throw new Error('bad JSON'); } })),
    { kind: 'unavailable' },
  );

  const result = await checkAdminSession((_url, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  }), Math.min(ADMIN_SESSION_TIMEOUT_MS, 10));
  assert.deepEqual(result, { kind: 'unavailable' });
});

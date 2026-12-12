import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import jwt from 'jsonwebtoken';
import * as sessionBinding from '../lib/session-record-binding.mjs';

const source = await readFile(new URL('../lib/jwt.js', import.meta.url), 'utf8');

async function loadJwt(env) {
  const context = vm.createContext({ process: { env }, Date });
  const mod = new vm.SourceTextModule(source, { context });
  const dep = new vm.SyntheticModule(['default'], function () { this.setExport('default', jwt); }, { context });
  await mod.link(spec => {
    if (spec === './session-record-binding.mjs') {
      return new vm.SyntheticModule(Object.keys(sessionBinding), function () {
        for (const [key, value] of Object.entries(sessionBinding)) this.setExport(key, value);
      }, { context });
    }
    if (spec !== 'jsonwebtoken') throw Error('Unexpected dependency ' + spec);
    return dep;
  });
  await mod.evaluate();
  return mod.namespace;
}

test('runtime load fails closed without JWT_SECRET', async () => {
  await assert.rejects(loadJwt({}), /JWT_SECRET environment variable is not set/);
  await assert.rejects(loadJwt({ NODE_ENV: 'production' }), /JWT_SECRET environment variable is not set/);
});

test('compilation loads without JWT_SECRET but cannot sign or verify', async () => {
  for (const env of [{ PUNCHLISTINGS_BUILD: '1' }, { NEXT_PHASE: 'phase-production-build' }]) {
    const auth = await loadJwt(env);
    assert.throws(() => auth.signAccessToken({ id: 'u', role: 'client' }), /JWT_SECRET/);
    assert.throws(() => auth.signRefreshToken({ id: 'u' }), /JWT_SECRET/);
    assert.throws(() => auth.signPreviewToken({ id: 'u', role: 'client' }, { id: 'a' }), /JWT_SECRET/);
    assert.throws(() => auth.verifyToken('x.y.z'), /JWT_SECRET/);
  }
});

test('configured secret signs and verifies; a different secret rejects', async () => {
  const auth = await loadJwt({ JWT_SECRET: 'fixture-secret-a' });
  const token = auth.signAccessToken({ id: 'u', role: 'client', tokenVersion: 0 });
  assert.equal(auth.verifyToken(token).sub, 'u');
  const other = await loadJwt({ JWT_SECRET: 'fixture-secret-b' });
  assert.equal(other.verifyToken(token), null);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const frontendRoot = new URL('..', import.meta.url);
const read = (path) => readFile(new URL(path, frontendRoot), 'utf8');

test('frontend manifest, lockfile, and Replit runtime declare the same supported Node line', async () => {
  const manifest = JSON.parse(await read('package.json'));
  const lock = JSON.parse(await read('package-lock.json'));
  const replConfig = await readFile(new URL('../.replit', frontendRoot), 'utf8');
  const testRunner = await readFile(new URL('../scripts/run-frontend-tests.sh', frontendRoot), 'utf8');

  assert.deepEqual(lock.packages[''].engines, manifest.engines);
  assert.equal(manifest.engines.node, '>=20.20.0 <23');
  assert.equal(manifest.engines.npm, '>=10.8.2 <11');
  assert.match(replConfig, /nodejs-20/);
  assert.match(testRunner, /v22\\\./);
});

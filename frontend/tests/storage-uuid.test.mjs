import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);

test('object storage request packages no longer install vulnerable UUID copies', async () => {
  const lockfile = JSON.parse(await readFile(new URL('../package-lock.json', import.meta.url), 'utf8'));
  const uuidPackages = Object.entries(lockfile.packages)
    .filter(([path]) => /(?:^|\/)node_modules\/uuid$/.test(path));
  assert.deepEqual(uuidPackages.map(([, entry]) => entry.version), ['11.1.1']);
  assert.equal(lockfile.packages['node_modules/gaxios'].dependencies.uuid, undefined);
  assert.equal(lockfile.packages['node_modules/teeny-request'].dependencies.uuid, undefined);

  for (const name of ['gaxios', 'teeny-request']) {
    const metadata = require(`${name}/package.json`);
    assert.equal(metadata.dependencies.uuid, undefined);
  }

  const gaxiosSource = await readFile(require.resolve('gaxios/build/src/gaxios.js'), 'utf8');
  const teenySource = await readFile(require.resolve('teeny-request/build/src/index.js'), 'utf8');
  assert.match(gaxiosSource, /require\("node:crypto"\)/);
  assert.match(gaxiosSource, /randomUUID\(\)/);
  assert.doesNotMatch(gaxiosSource, /require\("uuid"\)/);
  assert.match(teenySource, /require\("node:crypto"\)/);
  assert.match(teenySource, /randomUUID\(\)/);
  assert.doesNotMatch(teenySource, /require\("uuid"\)/);

  assert.ok(require('gaxios'));
  assert.equal(typeof require('teeny-request').teenyRequest, 'function');
});

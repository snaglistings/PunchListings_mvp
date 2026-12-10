import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { Readable } from 'node:stream';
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

test('gaxios and teeny-request send multipart requests with unique boundaries to loopback', async () => {
  const { request } = require('gaxios');
  const { teenyRequest } = require('teeny-request');
  const received = [];
  const server = createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      received.push({
        contentType: req.headers['content-type'],
        body: Buffer.concat(chunks).toString('utf8'),
      });
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('accepted');
    });
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const url = `http://127.0.0.1:${address.port}/multipart`;
    const gaxiosResponse = await request({
      url,
      method: 'POST',
      timeout: 5000,
      noProxy: ['127.0.0.1'],
      responseType: 'text',
      multipart: [
        { headers: { 'Content-Type': 'text/plain' }, content: 'gaxios metadata' },
        { headers: { 'Content-Type': 'text/plain' }, content: 'gaxios payload' },
      ],
    });
    assert.equal(gaxiosResponse.status, 200);
    assert.equal(gaxiosResponse.data, 'accepted');

    const teenyResponse = await new Promise((resolve, reject) => {
      teenyRequest({
        uri: url,
        method: 'POST',
        timeout: 5000,
        headers: {},
        multipart: [
          { 'Content-Type': 'text/plain', body: 'teeny metadata' },
          { 'Content-Type': 'text/plain', body: Readable.from('teeny payload') },
        ],
      }, (error, response, body) => {
        if (error) return reject(error);
        resolve({ response, body });
      });
    });
    assert.equal(teenyResponse.response.statusCode, 200);
    assert.equal(teenyResponse.body, 'accepted');

    assert.equal(received.length, 2);
    const boundaries = received.map(({ contentType }) => {
      const match = /^multipart\/related;\s*boundary="?([0-9a-f-]+)"?$/i.exec(contentType);
      assert.ok(match, `Expected a valid UUID multipart boundary, received ${contentType}`);
      assert.match(
        match[1],
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      );
      return match[1];
    });
    assert.notEqual(boundaries[0], boundaries[1], 'each package must generate a unique boundary');

    for (const [index, body] of received.map(({ body }, index) => [index, body])) {
      const boundary = boundaries[index];
      assert.ok(body.includes(`--${boundary}\r\n`), 'multipart body must use its header boundary');
      assert.ok(body.includes(`--${boundary}--`), 'multipart body must include its closing boundary');
    }
    assert.match(received[0].body, /gaxios metadata/);
    assert.match(received[0].body, /gaxios payload/);
    assert.match(received[1].body, /teeny metadata/);
    assert.match(received[1].body, /teeny payload/);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
});

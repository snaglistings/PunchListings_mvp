import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import test from 'node:test';
import { createLandingMediaAssetResponse } from '../lib/landing-media-delivery.mjs';

test('public asset response streams stored bytes and honors byte ranges', async () => {
  const bytes = Buffer.from('landing-media-delivery-fixture');
  const storage = {
    async exists() {
      return { ok: true, value: true };
    },
    downloadAsStream() {
      return Readable.from([bytes]);
    },
  };

  const full = await createLandingMediaAssetResponse({
    storage,
    storageKey: 'landing-page/fixture.png',
    mimeType: 'image/png',
    sizeBytes: bytes.length,
    rangeHeader: null,
  });
  assert.equal(full.status, 200);
  assert.equal(full.headers.get('content-disposition'), 'inline');
  assert.deepEqual(Buffer.from(await full.arrayBuffer()), bytes);

  const range = await createLandingMediaAssetResponse({
    storage,
    storageKey: 'landing-page/fixture.png',
    mimeType: 'image/png',
    sizeBytes: bytes.length,
    rangeHeader: 'bytes=0-7',
  });
  assert.equal(range.status, 206);
  assert.equal(range.headers.get('content-range'), `bytes 0-7/${bytes.length}`);
  assert.deepEqual(Buffer.from(await range.arrayBuffer()), bytes.subarray(0, 8));
});

test('public asset response rejects invalid ranges and reports missing stored objects', async () => {
  let existsCalls = 0;
  const storage = {
    async exists() {
      existsCalls += 1;
      return { ok: true, value: false };
    },
    downloadAsStream() {
      throw new Error('Missing objects must not be streamed');
    },
  };
  const invalidRange = await createLandingMediaAssetResponse({
    storage,
    storageKey: 'landing-page/fixture.png',
    mimeType: 'image/png',
    sizeBytes: 8,
    rangeHeader: 'bytes=99-',
  });
  assert.equal(invalidRange.status, 416);
  assert.equal(existsCalls, 0);

  const missing = await createLandingMediaAssetResponse({
    storage,
    storageKey: 'landing-page/fixture.png',
    mimeType: 'image/png',
    sizeBytes: 8,
    rangeHeader: null,
  });
  assert.equal(missing, null);
  assert.equal(existsCalls, 1);
});

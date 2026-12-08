import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { localMediaStorage } from '../lib/staging-media-storage.mjs';
import { validateMediaFile } from '../lib/landing-media-shared.js';
import { parseMediaRange, sliceMediaStream } from '../lib/landing-media-range.js';

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j5E0AAAAASUVORK5CYII=',
  'base64'
);
const TINY_PNG_REPLACEMENT = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);

test('media lifecycle: validation, isolated storage upload, range display, replacement cleanup, and deletion', async () => {
  // Reject disguised/corrupt content and MIME mismatch
  const bad = validateMediaFile({ name: 'fake.png', type: 'image/png', size: 12 }, Buffer.from('not a png!!!'));
  assert.ok(bad.error);
  const mismatch = validateMediaFile({ name: 'wrong.png', type: 'video/mp4', size: TINY_PNG.length }, TINY_PNG);
  assert.ok(mismatch.error);

  const valid = validateMediaFile({ name: 'hero-1.png', type: 'image/png', size: TINY_PNG.length }, TINY_PNG);
  assert.equal(valid.error, undefined);
  assert.equal(valid.mediaType, 'image');
  assert.equal(valid.ext, 'png');

  const root = await mkdtemp(join(tmpdir(), 'pl-media-lifecycle-'));
  try {
    const storage = localMediaStorage(root);
    const key1 = 'landing-page/hero-1.png';
    const key2 = 'landing-page/hero-1-replaced.png';

    // Upload + overwrite refusal + path traversal refusal
    assert.equal((await storage.uploadFromBytes(key1, TINY_PNG)).ok, true);
    assert.equal((await storage.uploadFromBytes(key1, TINY_PNG)).ok, false);
    assert.equal((await storage.uploadFromBytes('landing-page/../escape.png', TINY_PNG)).ok, false);
    assert.equal((await storage.exists(key1)).value, true);

    // Byte-range streaming display
    const range = parseMediaRange('bytes=0-7', TINY_PNG.length);
    assert.deepEqual(range, { start: 0, end: 7 });
    const rangeChunks = [];
    for await (const chunk of sliceMediaStream(storage.downloadAsStream(key1), range.start, range.end)) {
      rangeChunks.push(chunk);
    }
    assert.deepEqual(Buffer.concat(rangeChunks), TINY_PNG.subarray(0, 8));
    assert.equal(parseMediaRange('bytes=999-1000', TINY_PNG.length).invalid, true);

    // Replacement uploads new key and deletes old key
    assert.equal((await storage.uploadFromBytes(key2, TINY_PNG_REPLACEMENT)).ok, true);
    assert.equal((await storage.delete(key1, { ignoreNotFound: true })).ok, true);
    assert.equal((await storage.exists(key1)).value, false);
    assert.equal((await storage.exists(key2)).value, true);

    const replacedChunks = [];
    for await (const chunk of storage.downloadAsStream(key2)) replacedChunks.push(chunk);
    assert.deepEqual(Buffer.concat(replacedChunks), TINY_PNG_REPLACEMENT);

    // Deletion removes object completely
    assert.equal((await storage.delete(key2, { ignoreNotFound: true })).ok, true);
    assert.equal((await storage.exists(key2)).value, false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

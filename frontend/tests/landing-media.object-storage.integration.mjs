/**
 * Explicitly approved development-only checks against a dedicated non-production
 * Object Storage bucket. The default-discovery mode verifies the Replit sidecar
 * selects that test bucket without setting LANDING_MEDIA_BUCKET_ID. Both modes
 * use the real adapter, stream a loopback delivery response, and remove fixtures.
 *
 * Run from frontend/ with:
 *   APP_ENV=development \
 *   CONFIRM_OBJECT_STORAGE_QUALIFICATION=true \
 *   OBJECT_STORAGE_TEST_BUCKET_ID=<dedicated-test-bucket> \
 *   node tests/landing-media.object-storage.integration.mjs
 *
 * To test SDK default-bucket discovery, ensure the Replit default bucket is the
 * dedicated test bucket and a separate production bucket ID is configured, then:
 *   APP_ENV=development \
 *   CONFIRM_OBJECT_STORAGE_QUALIFICATION=true \
 *   OBJECT_STORAGE_TEST_BUCKET_ID=<dedicated-test-bucket> \
 *   PRODUCTION_LANDING_MEDIA_BUCKET_ID=<separate-production-bucket> \
 *   node tests/landing-media.object-storage.integration.mjs --default-bucket-discovery
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import {
  validateObjectStorageDefaultTestEnvironment,
  validateObjectStorageDefaultTestQualification,
  validateObjectStorageTestQualification,
} from '../lib/provider-qualification.mjs';
import { getLandingMediaStorage } from '../lib/landing-media-storage.js';
import { createLandingMediaAssetResponse } from '../lib/landing-media-delivery.mjs';

const defaultBucketDiscovery = process.argv.includes('--default-bucket-discovery');

if (defaultBucketDiscovery) {
  validateObjectStorageDefaultTestEnvironment(process.env);
  let response;
  try {
    response = await fetch('http://127.0.0.1:1106/object-storage/default-bucket');
  } catch {
    throw new Error('Replit default-bucket discovery is unavailable; no objects were written');
  }
  assert.ok(response.ok, 'Replit default-bucket discovery did not return a successful response');
  let defaultBucket;
  try {
    defaultBucket = await response.json();
  } catch {
    throw new Error('Replit default-bucket discovery returned invalid data; no objects were written');
  }
  validateObjectStorageDefaultTestQualification(
    process.env,
    typeof defaultBucket?.bucketId === 'string' ? defaultBucket.bucketId : null,
  );
  console.log('PASS: Replit default-bucket discovery targets the dedicated development test bucket.');
} else {
  validateObjectStorageTestQualification(process.env);
  // Select the explicitly approved bucket only inside this short-lived test process.
  process.env.LANDING_MEDIA_BUCKET_ID = process.env.OBJECT_STORAGE_TEST_BUCKET_ID.trim();
}

const storage = getLandingMediaStorage();
const id = randomUUID();
const originalKey = `landing-page/${id}.png`;
const replacementKey = `landing-page/${id}-${Date.now()}.png`;
const videoKey = `landing-page/${id}.mp4`;
const originalBytes = Buffer.from('landing-media-object-storage-original-fixture');
const replacementBytes = Buffer.from('landing-media-object-storage-replacement-fixture');
const videoBytes = Buffer.alloc(2 * 1024 * 1024);
videoBytes.writeUInt32BE(24, 0);
videoBytes.write('ftyp', 4);
videoBytes.write('isom', 8);
videoBytes.writeUInt32BE(0x200, 12);
videoBytes.write('isomiso2', 16);
videoBytes.writeUInt32BE(videoBytes.length - 24, 24);
videoBytes.write('mdat', 28);
for (let offset = 32; offset < videoBytes.length; offset += 1) {
  videoBytes[offset] = (offset * 31 + (offset >>> 8)) & 0xff;
}
const fixtureKeys = [originalKey, replacementKey, videoKey];
let deliveredKey = originalKey;
let deliveredSize = originalBytes.length;
let deliveredMimeType = 'image/png';
let server;
let serverOrigin;

function requireStorageSuccess(result, operation) {
  assert.equal(result?.ok, true, `Object Storage ${operation} failed`);
}

async function deliverPublicAsset() {
  return fetch(`${serverOrigin}/asset`);
}

try {
  server = createServer(async (request, response) => {
    if (request.url !== '/asset' || request.method !== 'GET') {
      response.writeHead(404).end();
      return;
    }
    const asset = await createLandingMediaAssetResponse({
      storage,
      storageKey: deliveredKey,
      mimeType: deliveredMimeType,
      sizeBytes: deliveredSize,
      rangeHeader: request.headers.range || null,
    });
    if (!asset) {
      response.writeHead(404).end();
      return;
    }
    try {
      const body = Buffer.from(await asset.arrayBuffer());
      response.writeHead(asset.status, Object.fromEntries(asset.headers.entries()));
      response.end(body);
    } catch {
      if (!response.headersSent) response.writeHead(502);
      response.end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  serverOrigin = `http://127.0.0.1:${address.port}`;

  requireStorageSuccess(await storage.uploadFromBytes(originalKey, originalBytes), 'upload');
  assert.equal((await storage.exists(originalKey)).value, true, 'uploaded object exists');
  const originalResponse = await deliverPublicAsset();
  assert.equal(originalResponse.status, 200, 'public delivery responds successfully');
  assert.deepEqual(Buffer.from(await originalResponse.arrayBuffer()), originalBytes);
  assert.equal(originalResponse.headers.get('content-disposition'), 'inline');
  const originalRange = await fetch(`${serverOrigin}/asset`, { headers: { Range: 'bytes=0-7' } });
  assert.equal(originalRange.status, 206);
  assert.deepEqual(Buffer.from(await originalRange.arrayBuffer()), originalBytes.subarray(0, 8));

  requireStorageSuccess(await storage.uploadFromBytes(replacementKey, replacementBytes), 'replacement upload');
  deliveredKey = replacementKey;
  deliveredSize = replacementBytes.length;
  requireStorageSuccess(await storage.delete(originalKey, { ignoreNotFound: true }), 'replacement cleanup');
  assert.equal((await storage.exists(originalKey)).value, false, 'replaced object is removed');
  assert.equal((await storage.exists(replacementKey)).value, true, 'replacement object remains');
  const replacementResponse = await deliverPublicAsset();
  assert.equal(replacementResponse.status, 200, 'replacement is publicly delivered');
  assert.deepEqual(Buffer.from(await replacementResponse.arrayBuffer()), replacementBytes);
  console.log('PASS: replacement delivery succeeded and the previous object was removed.');

  requireStorageSuccess(await storage.uploadFromBytes(videoKey, videoBytes), 'video upload');
  deliveredKey = videoKey;
  deliveredSize = videoBytes.length;
  deliveredMimeType = 'video/mp4';
  const videoRanges = [
    { start: 0, end: 63 },
    { start: 128 * 1024 + 17, end: 128 * 1024 + 144 },
    { start: videoBytes.length - 257, end: videoBytes.length - 1 },
  ];
  for (const { start, end } of videoRanges) {
    const rangeResponse = await fetch(`${serverOrigin}/asset`, {
      headers: { Range: `bytes=${start}-${end}` },
    });
    assert.equal(rangeResponse.status, 206, `video range ${start}-${end} responds with partial content`);
    assert.equal(rangeResponse.headers.get('accept-ranges'), 'bytes');
    assert.equal(rangeResponse.headers.get('content-range'), `bytes ${start}-${end}/${videoBytes.length}`);
    assert.equal(rangeResponse.headers.get('content-length'), String(end - start + 1));
    assert.equal(rangeResponse.headers.get('content-type'), 'video/mp4');
    assert.deepEqual(
      Buffer.from(await rangeResponse.arrayBuffer()),
      videoBytes.subarray(start, end + 1),
      `video range ${start}-${end} returns the requested bytes`,
    );
  }
  console.log('PASS: multiple byte ranges streamed correctly from the cloud-backed video fixture.');
  if (process.argv.includes('--simulate-failure-after-upload')) {
    throw new Error('Controlled failure after fixture uploads');
  }

  console.log('PASS: test object uploaded and streamed through the public-delivery path.');

  requireStorageSuccess(await storage.delete(replacementKey, { ignoreNotFound: true }), 'deletion');
  assert.equal((await storage.exists(replacementKey)).value, false, 'deleted object is absent');
  assert.equal((await deliverPublicAsset()).status, 404, 'deleted object is no longer delivered');
  console.log('PASS: deletion removed the object and public delivery returned 404.');
} finally {
  let cleanupFailed = false;
  for (const key of fixtureKeys) {
    try {
      const deleted = await storage.delete(key, { ignoreNotFound: true });
      if (!deleted?.ok) cleanupFailed = true;
      const exists = await storage.exists(key);
      if (!exists?.ok || exists.value) cleanupFailed = true;
    } catch {
      cleanupFailed = true;
    }
  }
  if (server?.listening) {
    server.close();
    await once(server, 'close');
  }
  if (cleanupFailed) throw new Error('Object Storage fixture cleanup could not be confirmed');
  console.log('PASS: finally removed all test objects and confirmed they are absent.');
}

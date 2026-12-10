/**
 * Development-only acceptance check. Creates isolated temporary role accounts
 * and tiny real media objects, then removes its own fixtures in finally.
 * Run: node tests/landing-media.integration.mjs
 */
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MongoClient } from 'mongodb';
import bcrypt from 'bcryptjs';

const dbName = process.env.DB_NAME || '';
const failureInjection = process.env.PUNCHLISTINGS_LOCAL_HTTP_FAILURE_INJECTION || '';
const safeProviderKeys = [
  'RESEND_API_KEY','STRIPE_API_KEY','STRIPE_SECRET_KEY','STRIPE_WEBHOOK_SECRET',
  'TWILIO_AUTH_TOKEN','TWILIO_ACCOUNT_SID','GROQ_API_KEY','OPENAI_API_KEY',
  'EMERGENT_LLM_KEY','LANDING_MEDIA_BUCKET_ID','PRODUCTION_LANDING_MEDIA_BUCKET_ID',
];
if (
  process.env.APP_ENV !== 'isolated'
  || process.env.CONFIRM_ISOLATED_STAGING !== 'true'
  || process.env.APP_ORIGIN !== 'http://127.0.0.1:5001'
  || !/^policy_staging_[A-Za-z0-9_]+$/.test(dbName)
  || process.env.MONGO_URL !== `mongodb://127.0.0.1:42491/${dbName}`
  || process.env.TWILIO_MODE !== 'mock'
  || process.env.SMS_LIVE_APPROVED !== 'false'
  || process.env.EMAIL_PROVIDER_ENABLED !== 'false'
  || process.env.LANDING_MEDIA_STORAGE_MODE !== 'isolated-local'
  || !['', 'landing-media'].includes(failureInjection)
  || safeProviderKeys.some(key => process.env[key])
) {
  throw new Error('Refusing media acceptance outside the disposable loopback environment');
}
const base = process.env.APP_ORIGIN;
const client = new MongoClient(process.env.MONGO_URL, { serverSelectionTimeoutMS: 3000 });
const fixtureUsers = [];
const fixtureMedia = [];
const results = [];
let D;
let adminCookie;
let originalSettings;
let originalOrders = [];
let settingsTouched = false;
let artifactDir;

async function api(path, { cookie, ...options } = {}) {
  const response = await fetch(`${base}${path}`, {
    ...options,
    headers: { ...(cookie ? { Cookie: cookie } : {}), ...options.headers },
  });
  const text = await response.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  if (response.status === 503 && data?.code === 'SESSION_STATUS_UNAVAILABLE') {
    console.error(`SESSION_STATUS_UNAVAILABLE: ${data.cause || 'SESSION_STATUS_INVALID_PAYLOAD'} (${options.method || 'GET'} ${path})`);
  }
  return { response, data };
}

async function createAccount(role) {
  const id = randomUUID();
  const password = randomBytes(24).toString('hex');
  const email = `media-test-${id}@example.invalid`;
  fixtureUsers.push(id);
  await D.collection('users').insertOne({
    id, email, name: 'Temporary media acceptance account', role,
    password: await bcrypt.hash(password, 10), tokenVersion: 0,
    createdAt: new Date(),
  });
  const response = await fetch(`${base}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, role }),
  });
  assert.equal(response.status, 200, `${role} fixture sign-in`);
  const cookies = response.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
  assert.ok(cookies.includes('pl_access_token='), 'real signed session cookie returned');
  return cookies;
}

function jsonBody(value) {
  return { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) };
}

async function upload(files, cookie = adminCookie, replaceId) {
  const form = new FormData();
  for (const [name, type, bytes] of files) {
    form.append(replaceId ? 'file' : 'files', new Blob([bytes], { type }), name);
  }
  return api(`/api/admin/landing-media/${replaceId ? `${replaceId}/replace` : 'upload'}`, {
    method: 'POST', body: form, cookie,
  });
}

try {
  await client.connect();
  D = client.db(dbName);
  originalSettings = await D.collection('landing_page_media_settings').findOne({ id: 'global' });
  originalOrders = await D.collection('landing_page_media').find({}, { projection: { id: 1, displayOrder: 1, updatedAt: 1 } }).toArray();
  adminCookie = await createAccount('admin');
  const clientCookie = await createAccount('client');
  const proCookie = await createAccount('pro');
  const moderatorCookie = await createAccount('moderator');
  const subAdminCookie = await createAccount('subAdmin');

  const managementPaths = [
    ['/api/admin/landing-media', 'GET'],
    ['/api/admin/landing-media/upload', 'POST'],
    ['/api/admin/landing-media/not-real', 'PATCH'],
    ['/api/admin/landing-media/not-real', 'DELETE'],
    ['/api/admin/landing-media/not-real/replace', 'POST'],
    ['/api/admin/landing-media/reorder', 'POST'],
    ['/api/admin/landing-media/settings', 'PUT'],
  ];
  for (const cookie of [undefined, clientCookie, proCookie, moderatorCookie]) {
    for (const [path, method] of managementPaths) {
      const { response } = await api(path, { method, cookie });
      const expected = cookie ? 403 : 401;
      assert.equal(response.status, expected, `${method} ${path} denies non-manager`);
    }
  }
  assert.equal((await api('/api/admin/landing-media', { cookie: subAdminCookie })).response.status, 200);
  results.push('All seven management endpoints returned 401 for guests and 403 for clients, pros, and moderators; sub-admin read was permitted.');

  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j5E0AAAAASUVORK5CYII=', 'base64');
  artifactDir = await mkdtemp(join(tmpdir(), 'media-acceptance-'));
  const clipPath = join(artifactDir, 'acceptance-clip.mp4');
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=navy:s=320x180:d=4', '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', clipPath]);
  const clip = await readFile(clipPath);
  const bad = await upload([['bad.png', 'image/png', Buffer.from('not an image')]]);
  assert.equal(bad.response.status, 400);
  assert.match(bad.data.error, /content/);
  const mismatch = await upload([['wrong.png', 'video/mp4', png]]);
  assert.equal(mismatch.response.status, 400);
  const empty = await upload([]);
  assert.equal(empty.response.status, 400);
  const uploaded = await upload([['acceptance-photo.png', 'image/png', png], ['acceptance-clip.mp4', 'video/mp4', clip]]);
  assert.equal(uploaded.response.status, 201, uploaded.data.error);
  for (const item of uploaded.data.media) fixtureMedia.push(item.id);
  const [image, video] = uploaded.data.media;
  results.push('Real image and MP4 batch upload succeeded; empty, disguised, and mismatched uploads returned understandable errors.');

  const savedImage = await api(`/api/admin/landing-media/${image.id}`, {
    method: 'PATCH', cookie: adminCookie, ...jsonBody({
      title: 'Acceptance image edited', durationSeconds: 4, transitionDurationMs: 500,
      transitionType: 'fade', focalPosition: '50% 0%',
    }),
  });
  assert.equal(savedImage.response.status, 200, savedImage.data.error);
  const savedVideo = await api(`/api/admin/landing-media/${video.id}`, {
    method: 'PATCH', cookie: adminCookie, ...jsonBody({
      title: 'Acceptance video edited', durationSeconds: 5, playbackMode: 'loop',
      videoStartSeconds: 0.5, videoEndSeconds: 3,
    }),
  });
  assert.equal(savedVideo.response.status, 200);
  assert.equal((await api(`/api/admin/landing-media/${video.id}`, {
    method: 'PATCH', cookie: adminCookie, ...jsonBody({ videoStartSeconds: 4 }),
  })).response.status, 400, 'start cannot pass an existing end');
  const savedSettings = {
    enabled: true, paused: true, defaultImageDurationSeconds: 8, defaultVideoDurationSeconds: 16,
    transitionDurationMs: 800, transitionType: 'fade', autoplayVideos: true, loopVideos: true,
    zoomEnabled: false, overlayEnabled: true, overlayOpacity: 0.5, pauseWhenHidden: true,
    mobileImageOnly: true, fallbackMediaId: image.id, reducedMotionFallbackMediaId: image.id,
  };
  settingsTouched = true;
  const configured = await api('/api/admin/landing-media/settings', {
    method: 'PUT', cookie: adminCookie, ...jsonBody(savedSettings),
  });
  assert.equal(configured.response.status, 200, configured.data.error);
  const listing = await api('/api/admin/landing-media', { cookie: adminCookie });
  assert.equal(listing.data.media.find(item => item.id === image.id).durationSeconds, 4);
  assert.equal(listing.data.media.find(item => item.id === video.id).playbackMode, 'loop');
  assert.equal(listing.data.settings.paused, true);
  assert.equal(listing.data.settings.overlayOpacity, 0.5);
  if (failureInjection === 'landing-media') {
    throw new Error('CONTROLLED_FAILURE: landing-media fixtures created');
  }
  const orderedIds = [video.id, image.id, ...listing.data.media.map(item => item.id).filter(id => !fixtureMedia.includes(id))];
  assert.equal((await api('/api/admin/landing-media/reorder', {
    method: 'POST', cookie: adminCookie, ...jsonBody({ ids: orderedIds }),
  })).response.status, 200);
  const publicRead = await api('/api/landing-media');
  assert.equal(publicRead.data.media[0].id, video.id);
  assert.equal(publicRead.data.settings.paused, true);
  assert.equal(publicRead.data.settings.updatedBy, undefined);
  for (const item of publicRead.data.media) {
    assert.equal(item.storageKey, undefined);
    assert.equal(item.createdBy, undefined);
  }
  results.push('Edit, per-item playback and focal settings, ordering, pause, global settings, and public-safe projections persisted.');

  const rangeResponse = await fetch(`${base}/api/landing-media/assets/${video.id}`, { headers: { Range: 'bytes=0-15' } });
  assert.equal(rangeResponse.status, 206);
  assert.equal((await rangeResponse.arrayBuffer()).byteLength, 16);
  const imageResponse = await fetch(`${base}/api/landing-media/assets/${image.id}`);
  assert.equal(imageResponse.status, 200);
  assert.deepEqual(Buffer.from(await imageResponse.arrayBuffer()), png);
  const invalidRange = await fetch(`${base}/api/landing-media/assets/${video.id}`, { headers: { Range: 'bytes=999999999-' } });
  assert.equal(invalidRange.status, 416);
  assert.equal((await upload([['replacement.png', 'image/png', png]], adminCookie, image.id)).response.status, 200);
  assert.equal((await upload([['replacement.mp4', 'video/mp4', clip]], adminCookie, video.id)).response.status, 200);
  assert.equal((await upload([['incorrect.png', 'image/png', png]], adminCookie, video.id)).response.status, 400);
  await api(`/api/admin/landing-media/${image.id}`, { method: 'PATCH', cookie: adminCookie, ...jsonBody({ isActive: false }) });
  assert.equal((await api('/api/landing-media')).data.media.some(item => item.id === image.id), false);
  assert.equal((await fetch(`${base}/api/landing-media/assets/${image.id}`)).status, 404);
  assert.equal((await fetch(`${base}/api/landing-media/assets/${image.id}`, { headers: { Cookie: adminCookie } })).status, 200);
  await api(`/api/admin/landing-media/${image.id}`, { method: 'PATCH', cookie: adminCookie, ...jsonBody({ isActive: true }) });
  assert.equal((await api('/api/landing-media')).data.media.some(item => item.id === image.id), true);
  results.push('Public asset delivery, video ranges, image/video replacement, type protection, and active/inactive access passed.');
} finally {
  try {
    if (adminCookie) {
      for (const id of fixtureMedia) {
        const deleted = await api(`/api/admin/landing-media/${id}`, { method: 'DELETE', cookie: adminCookie });
        assert.equal(deleted.response.status, 200, `fixture cleanup: ${deleted.data.error || id}`);
        assert.equal((await fetch(`${base}/api/landing-media/assets/${id}`)).status, 404);
      }
    }
    if (D) {
      // Only this disposable database is touched; no managed records are eligible.
      await D.collection('users').deleteMany({ id: { $in: fixtureUsers } });
      for (const item of originalOrders) {
        await D.collection('landing_page_media').updateOne({ id: item.id }, {
          $set: { displayOrder: item.displayOrder, updatedAt: item.updatedAt },
        });
      }
      if (settingsTouched) {
        if (originalSettings) await D.collection('landing_page_media_settings').replaceOne({ id: 'global' }, originalSettings);
        else await D.collection('landing_page_media_settings').deleteOne({ id: 'global' });
      }
      if (failureInjection === 'landing-media') {
        assert.equal(await D.collection('users').countDocuments({ id: { $in: fixtureUsers } }), 0,
          'controlled failure removes temporary accounts');
        assert.equal(await D.collection('landing_page_media').countDocuments({ id: { $in: fixtureMedia } }), 0,
          'controlled failure removes temporary media');
        assert.deepEqual(await D.collection('landing_page_media_settings').findOne({ id: 'global' }), originalSettings,
          'controlled failure restores original media settings');
      }
    }
  } finally {
    try {
      if (artifactDir) await rm(artifactDir, { recursive: true, force: true });
      if (failureInjection === 'landing-media' && artifactDir) {
        await assert.rejects(access(artifactDir), { code: 'ENOENT' },
          'controlled failure removes its temporary media artifacts');
        console.log('PASS: controlled failure removed temporary accounts, media, settings changes, and artifacts.');
      }
    } finally {
      await client.close();
    }
  }
}
results.push('Permanent deletion removed the temporary objects and public access; fixture accounts and settings were cleaned up.');
console.log(results.map(result => `PASS: ${result}`).join('\n'));

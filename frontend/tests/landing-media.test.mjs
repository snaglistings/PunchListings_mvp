import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { readFileSync } from 'node:fs';
import {
  DEFAULT_LANDING_MEDIA_SETTINGS, MAX_IMAGE_BYTES, normalizeSettings,
  publicLandingMedia, publicLandingSettings, sanitizeFilename, validateMediaFile,
} from '../lib/landing-media-shared.js';
import { parseMediaRange, sliceMediaStream } from '../lib/landing-media-range.js';

test('safe settings retain pause, motion, mobile, and bounded durations', () => {
  const settings = normalizeSettings({ paused: true, overlayOpacity: 10, defaultImageDurationSeconds: -8, transitionType: 'script' });
  assert.equal(settings.paused, true);
  assert.equal(settings.overlayOpacity, 0.8);
  assert.equal(settings.defaultImageDurationSeconds, 3);
  assert.equal(settings.transitionType, 'crossfade');
  assert.equal(DEFAULT_LANDING_MEDIA_SETTINGS.mobileImageOnly, true);
  const publicSettings = publicLandingSettings({ ...settings, storageKey: 'private', updatedBy: 'someone' });
  assert.equal(publicSettings.storageKey, undefined);
  assert.equal(publicSettings.updatedBy, undefined);
});

test('public projection never leaks storage or administrative metadata', () => {
  const result = publicLandingMedia({
    id: 'example', title: 'Kitchen', isActive: true, createdAt: '2026-01-01',
    storageKey: 'private/key', createdBy: 'admin', _id: 'internal',
    thumbnailUrl: 'https://untrusted.example/tracker',
  });
  assert.equal(result.storageKey, undefined);
  assert.equal(result.createdBy, undefined);
  assert.equal(result._id, undefined);
  assert.equal(result.thumbnailUrl, '');
  assert.match(result.mediaUrl, /^\/api\/landing-media\/assets\/example\?v=/);
});

test('upload validation accepts supported signatures and rejects mismatches', () => {
  const png = Buffer.from('89504e470d0a1a0a00000000', 'hex');
  assert.equal(validateMediaFile({ name: 'photo.png', type: 'image/png', size: png.length }, png).mediaType, 'image');
  assert.match(validateMediaFile({ name: 'photo.png', type: 'video/mp4', size: png.length }, png).error, /do not match/);
  assert.match(validateMediaFile({ name: 'photo.png', type: 'image/png', size: 4 }, Buffer.from('evil')).error, /content/);
  assert.match(validateMediaFile({ name: 'photo.svg', type: 'image/svg+xml', size: 4 }, png).error, /Use JPG/);
  assert.match(validateMediaFile({ name: 'photo.png', size: MAX_IMAGE_BYTES + 1 }, png).error, /15 MB/);
  const mp4 = Buffer.from('000000186674797069736f6d', 'hex');
  assert.equal(validateMediaFile({ name: 'clip.mp4', type: 'video/mp4', size: mp4.length }, mp4).mediaType, 'video');
  const webm = Buffer.from('1a45dfa300000000', 'hex');
  assert.equal(validateMediaFile({ name: 'clip.webm', type: 'video/webm', size: webm.length }, webm).mediaType, 'video');
  assert.equal(sanitizeFilename('../../photo\u0000.png'), 'photo.png');
});

test('video range handling accepts closed, open and suffix requests', () => {
  assert.deepEqual(parseMediaRange('bytes=10-19', 100), { start: 10, end: 19 });
  assert.deepEqual(parseMediaRange('bytes=10-', 100), { start: 10, end: 99 });
  assert.deepEqual(parseMediaRange('bytes=-10', 100), { start: 90, end: 99 });
  assert.deepEqual(parseMediaRange('bytes=0-999', 100), { start: 0, end: 99 });
  for (const value of ['bytes=999-', 'bytes=20-10', 'bytes=0-1,5-9', 'bytes=-0', 'garbage']) {
    assert.equal(parseMediaRange(value, 100).invalid, true, value);
  }
});

test('range streaming returns exactly the requested bytes', async () => {
  const input = Readable.from([Buffer.from('01234'), Buffer.from('56789'), Buffer.from('abcde')]);
  const chunks = [];
  for await (const chunk of sliceMediaStream(input, 3, 11)) chunks.push(chunk);
  assert.equal(Buffer.concat(chunks).toString(), '3456789ab');
  assert.equal(input.destroyed, true);
});

test('shared light and dark palette button pairs meet AA text contrast', () => {
  const css = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');
  function luminance(value) {
    const [hue, saturation, lightness] = value.replaceAll('%', '').split(' ').map(Number);
    const s = saturation / 100;
    const l = lightness / 100;
    const a = s * Math.min(l, 1 - l);
    const channel = n => {
      const k = (n + hue / 30) % 12;
      const v = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(0) + 0.7152 * channel(8) + 0.0722 * channel(4);
  }
  let pairs = 0;
  for (const [, selector, block] of css.matchAll(/([^{}]+)\{([^{}]+)\}/g)) {
    const declarations = Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(\d+(?:\.\d+)? \d+(?:\.\d+)?% \d+(?:\.\d+)?%)/g)]
      .map(([, name, value]) => [name, value]));
    for (const name of ['primary', 'secondary', 'accent', 'destructive']) {
      if (!declarations[name] || !declarations[`${name}-foreground`]) continue;
      const [dark, light] = [luminance(declarations[name]), luminance(declarations[`${name}-foreground`])].sort((a, b) => a - b);
      const ratio = (light + 0.05) / (dark + 0.05);
      assert.ok(ratio >= 4.5, `${selector.trim()} ${name} text contrast ${ratio.toFixed(2)}:1`);
      pairs++;
    }
  }
  assert.ok(pairs >= 25, 'all palette pairs were checked');
});

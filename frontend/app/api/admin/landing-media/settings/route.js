import { db, json } from '@/lib/api-helpers';
import { requireAdminOrSubAdmin } from '@/lib/rbac';
import {
  LANDING_MEDIA_COLLECTION,
  LANDING_MEDIA_SETTINGS_COLLECTION,
  normalizeSettings,
} from '@/lib/landing-media-shared';

const SETTING_FIELDS = [
  'enabled',
  'paused',
  'defaultImageDurationSeconds',
  'defaultVideoDurationSeconds',
  'transitionDurationMs',
  'transitionType',
  'autoplayVideos',
  'loopVideos',
  'zoomEnabled',
  'overlayEnabled',
  'overlayOpacity',
  'pauseWhenHidden',
  'mobileImageOnly',
  'fallbackMediaId',
  'reducedMotionFallbackMediaId',
];

export async function PUT(req) {
  try {
    const D = await db();
    const admin = await requireAdminOrSubAdmin(req, D);
    if (!admin) return json({ error: 'forbidden' }, 403);
    await D.collection(LANDING_MEDIA_SETTINGS_COLLECTION).createIndex({ id: 1 }, { unique: true });
    const body = await req.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'Provide a settings object.' }, 400);
    if (typeof body?.enabled !== 'boolean') return json({ error: 'Slideshow enabled must be true or false.' }, 400);
    const booleans = ['enabled', 'paused', 'autoplayVideos', 'loopVideos', 'zoomEnabled', 'overlayEnabled', 'pauseWhenHidden', 'mobileImageOnly'];
    for (const key of booleans) {
      if (key in body && typeof body[key] !== 'boolean') return json({ error: `${key} must be true or false.` }, 400);
    }
    for (const [key, min, max] of [
      ['defaultImageDurationSeconds', 3, 60], ['defaultVideoDurationSeconds', 3, 60],
      ['transitionDurationMs', 250, 5000], ['overlayOpacity', 0, 0.8],
    ]) {
      if (key in body && (typeof body[key] !== 'number' || !Number.isFinite(body[key]) || body[key] < min || body[key] > max)) {
        return json({ error: `${key} must be between ${min} and ${max}.` }, 400);
      }
    }
    if ('transitionType' in body && !['fade', 'crossfade'].includes(body.transitionType)) {
      return json({ error: 'Choose fade or crossfade.' }, 400);
    }
    for (const key of ['fallbackMediaId', 'reducedMotionFallbackMediaId']) {
      if (key in body && (typeof body[key] !== 'string' || body[key].length > 80)) return json({ error: 'Invalid fallback image selection.' }, 400);
    }

    const existing = await D.collection(LANDING_MEDIA_SETTINGS_COLLECTION).findOne({ id: 'global' });
    const settings = normalizeSettings({ ...existing, ...Object.fromEntries(
      SETTING_FIELDS.filter((field) => field in body).map((field) => [field, body[field]])
    ) });
    for (const key of ['fallbackMediaId', 'reducedMotionFallbackMediaId']) {
      const selectedId = settings[key];
      if (!selectedId) continue;
      const selected = await D.collection(LANDING_MEDIA_COLLECTION).findOne({
        id: selectedId,
        mediaType: 'image',
        isActive: true,
      });
      if (!selected) return json({ error: 'Fallback media must be an active image in the library.' }, 400);
    }

    settings.updatedAt = new Date();
    settings.updatedBy = admin.id;
    await D.collection(LANDING_MEDIA_SETTINGS_COLLECTION).updateOne(
      { id: 'global' },
      { $set: settings, $setOnInsert: { id: 'global', createdAt: new Date() } },
      { upsert: true }
    );
    const saved = await D.collection(LANDING_MEDIA_SETTINGS_COLLECTION).findOne({ id: 'global' });
    const { _id, ...data } = saved;
    return json({ ok: true, settings: data });
  } catch (err) {
    console.error('[landing-media] settings save failed:', err?.message);
    return json({ error: 'Could not save slideshow settings' }, 500);
  }
}

import { db, json } from '@/lib/api-helpers';
import { requireModerator } from '@/lib/rbac';
import {
  LANDING_MEDIA_COLLECTION,
  LANDING_MEDIA_SETTINGS_COLLECTION,
  normalizeSettings,
} from '@/lib/landing-media-shared';

const SETTING_FIELDS = [
  'enabled',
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
    const admin = await requireModerator(req, D);
    if (!admin) return json({ error: 'forbidden' }, 403);
    const body = await req.json();
    if (typeof body?.enabled !== 'boolean') return json({ error: 'Slideshow enabled must be true or false.' }, 400);

    const settings = normalizeSettings(Object.fromEntries(
      SETTING_FIELDS.filter((field) => field in body).map((field) => [field, body[field]])
    ));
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

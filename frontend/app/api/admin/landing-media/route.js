import { db, json } from '@/lib/api-helpers';
import { requireAdminOrSubAdmin } from '@/lib/rbac';
import {
  DEFAULT_LANDING_MEDIA_SETTINGS,
  LANDING_MEDIA_COLLECTION,
  LANDING_MEDIA_SETTINGS_COLLECTION,
  normalizeSettings,
} from '@/lib/landing-media-shared';

export async function GET(req) {
  try {
    const D = await db();
    const admin = await requireAdminOrSubAdmin(req, D);
    if (!admin) return json({ error: 'forbidden' }, 403);

    const [media, savedSettings] = await Promise.all([
      D.collection(LANDING_MEDIA_COLLECTION)
        .find({})
        .sort({ displayOrder: 1, createdAt: 1 })
        .toArray(),
      D.collection(LANDING_MEDIA_SETTINGS_COLLECTION).findOne({ id: 'global' }),
    ]);
    return json({
      media: media.map(({ _id, ...item }) => item),
      settings: normalizeSettings(savedSettings || DEFAULT_LANDING_MEDIA_SETTINGS),
    });
  } catch (err) {
    console.error('[landing-media] admin read failed:', err?.message);
    return json({ error: 'Failed to load landing media' }, 500);
  }
}

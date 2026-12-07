import { db, json } from '@/lib/api-helpers';
import { validLandingAsset } from '@/lib/landing-media-safety.mjs';
import {
  DEFAULT_LANDING_MEDIA_SETTINGS,
  LANDING_MEDIA_COLLECTION,
  LANDING_MEDIA_SETTINGS_COLLECTION,
  normalizeSettings,
  publicLandingMedia,
  publicLandingSettings,
} from '@/lib/landing-media-shared';

export async function GET() {
  try {
    const D = await db();
    const [media, savedSettings] = await Promise.all([
      D.collection(LANDING_MEDIA_COLLECTION)
        .find({ isActive: true })
        .sort({ displayOrder: 1, createdAt: 1 })
        .toArray(),
      D.collection(LANDING_MEDIA_SETTINGS_COLLECTION).findOne({ id: 'global' }),
    ]);
    const settings = normalizeSettings(savedSettings || DEFAULT_LANDING_MEDIA_SETTINGS);
    return json({
      settings: publicLandingSettings(settings),
      media: media.filter(item => item.isActive === true && validLandingAsset(item)).map(publicLandingMedia),
    });
  } catch (err) {
    console.error('[landing-media] public read failed:', err?.message);
    return json({ error: 'Landing media is temporarily unavailable' }, 500);
  }
}

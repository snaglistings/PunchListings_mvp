import { db, json } from '@/lib/api-helpers';
import { getLandingMediaStorage } from '@/lib/landing-media-storage';
import { LANDING_MEDIA_COLLECTION } from '@/lib/landing-media-shared';
import { getUserFromRequest } from '@/lib/jwt';
import { createLandingMediaAssetResponse } from '@/lib/landing-media-delivery';

export const runtime = 'nodejs';

export async function GET(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    let media = await D.collection(LANDING_MEDIA_COLLECTION).findOne({ id, isActive: true });
    if (!media) {
      const user = await getUserFromRequest(req, D);
      if (!user || !['admin', 'subAdmin'].includes(user.role)) {
        return json({ error: 'Media not found' }, 404);
      }
      media = await D.collection(LANDING_MEDIA_COLLECTION).findOne({ id });
    }
    if (!media?.storageKey) return json({ error: 'Media not found' }, 404);

    const assetResponse = await createLandingMediaAssetResponse({
      storage: getLandingMediaStorage(),
      storageKey: media.storageKey,
      mimeType: media.mimeType,
      sizeBytes: media.sizeBytes,
      rangeHeader: req.headers.get('range'),
    });
    return assetResponse || json({ error: 'Media file is unavailable' }, 404);
  } catch (err) {
    console.error('[landing-media] asset read failed:', err?.message);
    return json({ error: 'Media file is unavailable' }, 503);
  }
}

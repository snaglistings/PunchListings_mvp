import { Readable } from 'node:stream';
import { db, json } from '@/lib/api-helpers';
import { getLandingMediaStorage } from '@/lib/landing-media-storage';
import { LANDING_MEDIA_COLLECTION } from '@/lib/landing-media-shared';
import { getUserFromRequest } from '@/lib/jwt';

export const runtime = 'nodejs';

export async function GET(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    let media = await D.collection(LANDING_MEDIA_COLLECTION).findOne({ id, isActive: true });
    if (!media) {
      const user = await getUserFromRequest(req, D);
      if (!user || !['admin', 'subAdmin', 'moderator'].includes(user.role)) {
        return json({ error: 'Media not found' }, 404);
      }
      media = await D.collection(LANDING_MEDIA_COLLECTION).findOne({ id });
    }
    if (!media?.storageKey) return json({ error: 'Media not found' }, 404);

    const storage = getLandingMediaStorage();
    const exists = await storage.exists(media.storageKey);
    if (!exists.ok || !exists.value) return json({ error: 'Media file is unavailable' }, 404);

    const stream = storage.downloadAsStream(media.storageKey);
    stream.on('error', (err) => console.error('[landing-media] asset stream failed:', err?.message));
    return new Response(Readable.toWeb(stream), {
      headers: {
        'Content-Type': media.mimeType || 'application/octet-stream',
        'Content-Disposition': 'inline',
        'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
        'X-Content-Type-Options': 'nosniff',
        'Accept-Ranges': 'none',
      },
    });
  } catch (err) {
    console.error('[landing-media] asset read failed:', err?.message);
    return json({ error: 'Media file is unavailable' }, 503);
  }
}

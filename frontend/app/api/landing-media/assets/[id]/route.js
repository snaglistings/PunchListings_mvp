import { Readable } from 'node:stream';
import { db, json } from '@/lib/api-helpers';
import { getLandingMediaStorage } from '@/lib/landing-media-storage';
import { LANDING_MEDIA_COLLECTION } from '@/lib/landing-media-shared';
import { getUserFromRequest } from '@/lib/jwt';
import { parseMediaRange, sliceMediaStream } from '@/lib/landing-media-range';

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

    const storage = getLandingMediaStorage();
    const range = parseMediaRange(req.headers.get('range'), media.sizeBytes);
    if (range?.invalid) {
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${media.sizeBytes}` } });
    }
    const exists = await storage.exists(media.storageKey);
    if (!exists.ok || !exists.value) return json({ error: 'Media file is unavailable' }, 404);

    const stream = storage.downloadAsStream(media.storageKey);
    stream.on('error', (err) => {
      // Normal when a byte-range response or a browser cancels a media request.
      if (err?.name !== 'AbortError' && err?.code !== 'ABORT_ERR') {
        console.error('[landing-media] asset stream failed:', err?.message);
      }
    });
    const body = range
      ? Readable.toWeb(Readable.from(sliceMediaStream(stream, range.start, range.end)))
      : Readable.toWeb(stream);
    return new Response(body, {
      status: range ? 206 : 200,
      headers: {
        'Content-Type': media.mimeType || 'application/octet-stream',
        'Content-Disposition': 'inline',
        'Cache-Control': 'private, no-cache',
        'X-Content-Type-Options': 'nosniff',
        'Accept-Ranges': 'bytes',
        ...(media.sizeBytes ? { 'Content-Length': String(range ? range.end - range.start + 1 : media.sizeBytes) } : {}),
        ...(range ? { 'Content-Range': `bytes ${range.start}-${range.end}/${media.sizeBytes}` } : {}),
      },
    });
  } catch (err) {
    console.error('[landing-media] asset read failed:', err?.message);
    return json({ error: 'Media file is unavailable' }, 503);
  }
}

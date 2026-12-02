import { db, json } from '@/lib/api-helpers';
import { requireAdminOrSubAdmin } from '@/lib/rbac';
import { getLandingMediaStorage } from '@/lib/landing-media-storage';
import { MAX_VIDEO_BYTES, validateMediaFile } from '@/lib/landing-media-shared';

export const runtime = 'nodejs';

export async function POST(req, { params }) {
  let newKey;
  let storage;
  let committed = false;
  try {
    const D = await db();
    const admin = await requireAdminOrSubAdmin(req, D);
    if (!admin) return json({ error: 'forbidden' }, 403);
    if (Number(req.headers.get('content-length')) > MAX_VIDEO_BYTES + 1024 * 1024) {
      return json({ error: 'Replacement files must be 50 MB or less.' }, 413);
    }
    const { id } = await params;
    const collection = D.collection('landing_page_media');
    const current = await collection.findOne({ id });
    if (!current) return json({ error: 'Media not found' }, 404);

    const form = await req.formData();
    const file = form.get('file');
    if (!file || typeof file.arrayBuffer !== 'function') return json({ error: 'Choose a replacement file.' }, 400);
    const buffer = Buffer.from(await file.arrayBuffer());
    const parsed = validateMediaFile(file, buffer);
    if (parsed.error) return json({ error: parsed.error }, 400);
    if (parsed.mediaType !== current.mediaType) return json({ error: 'Replace media with a file of the same type.' }, 400);

    storage = getLandingMediaStorage();
    const storageKey = `landing-page/${id}-${Date.now()}.${parsed.ext}`;
    newKey = storageKey;
    const uploaded = await storage.uploadFromBytes(storageKey, buffer);
    if (!uploaded.ok) {
      const message = uploaded.error?.message || '';
      const storageNotConfigured = /bucket name|bucket.*needed|not configured/i.test(message);
      return json({
        error: storageNotConfigured
          ? 'Persistent media storage is not configured. Create or select an App Storage bucket, then retry.'
          : 'Could not save the replacement to persistent media storage.',
      }, storageNotConfigured ? 503 : 502);
    }

    const now = new Date();
    const update = {
      storageKey,
      filename: parsed.filename,
      mimeType: parsed.mimeType,
      sizeBytes: file.size,
      mediaUrl: `/api/landing-media/assets/${id}?v=${now.getTime()}`,
      updatedAt: now,
    };
    const result = await collection.updateOne({ id }, { $set: update });
    if (!result.matchedCount) {
      await storage.delete(storageKey, { ignoreNotFound: true }).catch(() => {});
      return json({ error: 'Media was removed before the replacement completed.' }, 404);
    }
    committed = true;
    await storage.delete(current.storageKey, { ignoreNotFound: true }).catch((err) => {
      console.warn('[landing-media] replaced old object could not be removed:', err?.message);
    });
    const updated = await collection.findOne({ id });
    const { _id, ...media } = updated;
    return json({ ok: true, media });
  } catch (err) {
    if (storage && newKey && !committed) await storage.delete(newKey, { ignoreNotFound: true }).catch(() => {});
    console.error('[landing-media] replace failed:', err?.message);
    return json({ error: 'Could not replace landing media' }, 500);
  }
}

import { db, json } from '@/lib/api-helpers';
import { requireAdminOrSubAdmin } from '@/lib/rbac';
import { getLandingMediaStorage } from '@/lib/landing-media-storage';
import { v4 as uuidv4 } from 'uuid';
import {
  LANDING_MEDIA_COLLECTION,
  MAX_BATCH_BYTES,
  MAX_BATCH_FILES,
  MAX_IMAGE_BYTES,
  MAX_VIDEO_BYTES,
  sanitizeFilename,
  validateMediaFile,
} from '@/lib/landing-media-shared';

export const runtime = 'nodejs';

async function readFile(file) {
  const buffer = Buffer.from(await file.arrayBuffer());
  const validation = validateMediaFile(file, buffer);
  if (validation.error) return { error: validation.error };
  return { buffer, ...validation };
}

export async function POST(req) {
  const created = [];
  let pendingStorageKey;
  let storage;
  let collection;
  try {
    const D = await db();
    const admin = await requireAdminOrSubAdmin(req, D);
    if (!admin) return json({ error: 'forbidden' }, 403);
    if (Number(req.headers.get('content-length')) > MAX_BATCH_BYTES + 1024 * 1024) {
      return json({ error: 'The total upload must be 120 MB or less.' }, 413);
    }

    const form = await req.formData();
    const files = form.getAll('files').filter((entry) => typeof entry?.arrayBuffer === 'function');
    if (!files.length) return json({ error: 'Choose at least one media file.' }, 400);
    if (files.length > MAX_BATCH_FILES) return json({ error: `Upload up to ${MAX_BATCH_FILES} files at a time.` }, 400);

    const totalBytes = files.reduce((sum, file) => sum + Number(file.size || 0), 0);
    if (totalBytes > MAX_BATCH_BYTES) return json({ error: 'The total upload must be 120 MB or less.' }, 413);

    const largest = Math.max(...files.map((file) => Number(file.size || 0)));
    if (files.some((file) => file.size > MAX_IMAGE_BYTES && file.size <= MAX_VIDEO_BYTES && !/\.(mp4|webm)$/i.test(file.name || ''))) {
      return json({ error: 'Image files must be smaller than 15 MB.' }, 413);
    }
    if (largest > MAX_VIDEO_BYTES) return json({ error: 'Video files must be smaller than 50 MB.' }, 413);

    collection = D.collection(LANDING_MEDIA_COLLECTION);
    await collection.createIndex({ id: 1 }, { unique: true });
    await collection.createIndex({ isActive: 1, displayOrder: 1 });
    const lastItem = await collection.findOne({}, { sort: { displayOrder: -1 } });
    storage = getLandingMediaStorage();
    let displayOrder = (lastItem?.displayOrder ?? -1) + 1;

    for (const file of files) {
      const parsed = await readFile(file);
      if (parsed.error) {
        for (const item of created) {
          await storage.delete(item.storageKey, { ignoreNotFound: true }).catch(() => {});
          await collection.deleteOne({ id: item.id });
        }
        return json({ error: `${sanitizeFilename(file.name)}: ${parsed.error}` }, 400);
      }

      const id = uuidv4();
      const storageKey = `landing-page/${id}.${parsed.ext}`;
      pendingStorageKey = storageKey;
      const uploaded = await storage.uploadFromBytes(storageKey, parsed.buffer);
      if (!uploaded.ok) {
        for (const item of created) {
          await storage.delete(item.storageKey, { ignoreNotFound: true }).catch(() => {});
          await collection.deleteOne({ id: item.id });
        }
        const message = uploaded.error?.message || '';
        const storageNotConfigured = /bucket name|bucket.*needed|not configured/i.test(message);
        return json({
          error: storageNotConfigured
            ? 'Persistent media storage is not configured. Create or select an App Storage bucket, then retry.'
            : 'Could not save this file to persistent media storage.',
        }, storageNotConfigured ? 503 : 502);
      }

      const now = new Date();
      const item = {
        id,
        title: parsed.filename.replace(/\.[^.]+$/, ''),
        filename: parsed.filename,
        mediaType: parsed.mediaType,
        mimeType: parsed.mimeType,
        mediaUrl: `/api/landing-media/assets/${id}`,
        thumbnailUrl: '',
        storageKey,
        sizeBytes: file.size,
        // Null means inherit the current global default; custom values override it.
        durationSeconds: null,
        transitionDurationMs: null,
        transitionType: null,
        videoStartSeconds: 0,
        videoEndSeconds: 0,
        playbackMode: parsed.mediaType === 'video' ? 'timed' : 'timed',
        focalPosition: '50% 50%',
        displayOrder: displayOrder++,
        isActive: true,
        createdAt: now,
        updatedAt: now,
        createdBy: admin.id,
      };
      await collection.insertOne(item);
      created.push(item);
      pendingStorageKey = null;
    }

    return json({ ok: true, media: created.map(({ _id, ...item }) => item) }, 201);
  } catch (err) {
    if (storage && collection) {
      for (const item of created) {
        await storage.delete(item.storageKey, { ignoreNotFound: true }).catch(() => {});
        await collection.deleteOne({ id: item.id }).catch(() => {});
      }
      if (pendingStorageKey) await storage.delete(pendingStorageKey, { ignoreNotFound: true }).catch(() => {});
    }
    console.error('[landing-media] upload failed:', err?.message);
    return json({ error: /bucket name|bucket.*needed|not configured/i.test(err?.message || '')
      ? 'Persistent media storage is not configured. Create or select an App Storage bucket, then retry.'
      : 'Upload failed. Check the file and persistent storage setup, then retry.' }, 503);
  }
}

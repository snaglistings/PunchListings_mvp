import {createHash} from 'node:crypto';
import { db, json } from '@/lib/api-helpers';
import { requireAdminOrSubAdmin } from '@/lib/rbac';
import { getLandingMediaStorage } from '@/lib/landing-media-storage';
import {validLandingMediaId,validLandingAsset} from '@/lib/landing-media-safety.mjs';
import { MAX_VIDEO_BYTES, validateMediaFile } from '@/lib/landing-media-shared';

export const runtime = 'nodejs';

export async function POST(req, { params }) {
  let storage;
  try {
    const D = await db();
    const admin = await requireAdminOrSubAdmin(req, D);
    if (!admin) return json({ error: 'forbidden' }, 403);
    if (Number(req.headers.get('content-length')) > MAX_VIDEO_BYTES + 1024 * 1024) {
      return json({ error: 'Replacement files must be 50 MB or less.' }, 413);
    }
    const { id } = await params;
    if(!validLandingMediaId(id))return json({error:'Media not found'},404);
    const collection = D.collection('landing_page_media');
    const current = await collection.findOne({ id });
    if (!current) return json({ error: 'Media not found' }, 404);
    if(!current._id||current.uploadPending||current.deletePending||current.replacePending||current.retainedReplacementObject||!validLandingAsset(current,id)||await collection.findOne({id,_id:{$ne:current._id}})||await collection.findOne({storageKey:current.storageKey,_id:{$ne:current._id}}))return json({error:'Media requires reconciliation'},409);

    const form = await req.formData();
    const file = form.get('file');
    if (!file || typeof file.arrayBuffer !== 'function') return json({ error: 'Choose a replacement file.' }, 400);
    const buffer = Buffer.from(await file.arrayBuffer());
    const parsed = validateMediaFile(file, buffer);
    if (parsed.error) return json({ error: parsed.error }, 400);
    if (parsed.mediaType !== current.mediaType) return json({ error: 'Replace media with a file of the same type.' }, 400);

    storage = getLandingMediaStorage();
    const started=new Date();
    const storageKey = `landing-page/${id}-${started.getTime()}.${parsed.ext}`;
    if(storageKey===current.storageKey)return json({error:'Media changed; reload'},409);
    const guard={_id:current._id,id,storageKey:current.storageKey,updatedAt:current.updatedAt??null,uploadPending:null,deletePending:null,replacePending:null,retainedReplacementObject:null};
    const next={id,storageKey,filename:parsed.filename,mimeType:parsed.mimeType,mediaType:parsed.mediaType,sizeBytes:file.size};
    const sha256=createHash('sha256').update(buffer).digest('hex');
    const claimed=await collection.updateOne(guard,{$set:{replacePending:{startedAt:started,storageKey,next,sha256}}});
    if(claimed.matchedCount!==1)return json({error:'Media changed; reload'},409);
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
      retainedReplacementObject:current.storageKey,
    };
    const result = await collection.updateOne({_id:current._id,id,storageKey:current.storageKey,deletePending:null,'replacePending.startedAt':started,'replacePending.storageKey':storageKey}, { $set: update,$unset:{replacePending:''} });
    if (!result.matchedCount) {
      return json({ error: 'Media replacement requires reconciliation; uploaded object retained.' }, 409);
    }
    // Preserve durable old-key evidence until cleanup is positively confirmed.
    const cleanup=await storage.delete(current.storageKey,{ignoreNotFound:true}).catch(()=>null);
    if(cleanup?.ok)await collection.updateOne({_id:current._id,id,storageKey,retainedReplacementObject:current.storageKey},{$unset:{retainedReplacementObject:''}});
    const updated = await collection.findOne({_id:current._id,id,storageKey});
    if(!updated)return json({error:'Media changed; reload'},409);
    const { _id, ...media } = updated;
    return json({ ok: true, media });
  } catch (err) {
    // A lost DB acknowledgement may mean the new object is already referenced.
    // Keep pending metadata and objects for explicit reconciliation, never blindly delete.
    console.error('[landing-media] replace failed:', err?.message);
    return json({ error: 'Could not replace landing media' }, 500);
  }
}

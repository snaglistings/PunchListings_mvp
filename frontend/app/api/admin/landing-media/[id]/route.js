import { db, json } from '@/lib/api-helpers';
import { requireAdminOrSubAdmin } from '@/lib/rbac';
import { getLandingMediaStorage } from '@/lib/landing-media-storage';
import {validLandingMediaId,validLandingAsset} from '@/lib/landing-media-safety.mjs';
import { LANDING_MEDIA_COLLECTION } from '@/lib/landing-media-shared';

const EDITABLE_FIELDS = new Set([
  'title',
  'durationSeconds',
  'transitionDurationMs',
  'transitionType',
  'videoStartSeconds',
  'videoEndSeconds',
  'playbackMode',
  'focalPosition',
  'isActive',
]);

function validatePatch(body, current) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'Provide a media settings object.' };
  const update = {};
  for (const [key, value] of Object.entries(body || {})) {
    if (!EDITABLE_FIELDS.has(key)) continue;
    if (['durationSeconds', 'transitionDurationMs', 'transitionType'].includes(key) && value === null) {
      update[key] = null;
      continue;
    }
    if (key === 'title') {
      if (typeof value !== 'string') return { error: 'Title must be text.' };
      const title = String(value || '').trim();
      if (!title || title.length > 120) return { error: 'Title must be between 1 and 120 characters.' };
      update.title = title;
    } else if (key === 'isActive') {
      if (typeof value !== 'boolean') return { error: 'Active status must be true or false.' };
      update.isActive = value;
    } else if (key === 'transitionType') {
      if (!['crossfade', 'fade'].includes(value)) return { error: 'Invalid transition type.' };
      update.transitionType = value;
    } else if (key === 'playbackMode') {
      if (!['full', 'timed', 'loop'].includes(value)) return { error: 'Invalid video playback mode.' };
      update.playbackMode = value;
    } else if (key === 'focalPosition') {
      if (!['0% 0%', '50% 0%', '100% 0%', '0% 50%', '50% 50%', '100% 50%', '0% 100%', '50% 100%', '100% 100%'].includes(value)) {
        return { error: 'Invalid image focal position.' };
      }
      update.focalPosition = value;
    } else {
      const n = typeof value === 'number' ? value : NaN;
      if (!Number.isFinite(n)) return { error: `${key} must be a number.` };
      if (key === 'durationSeconds' && (n < 3 || n > 60)) return { error: 'Display duration must be between 3 and 60 seconds.' };
      if (key === 'transitionDurationMs' && (n < 250 || n > 5000)) return { error: 'Transition duration must be between 250 and 5000 milliseconds.' };
      if (key === 'videoStartSeconds' && (n < 0 || n > 3600)) return { error: 'Video start must be between 0 and 3600 seconds.' };
      if (key === 'videoEndSeconds' && (n < 0 || n > 3600)) return { error: 'Video end must be between 0 and 3600 seconds.' };
      update[key] = Math.round(n * 100) / 100;
    }
  }
  if (current.mediaType === 'image' && ('videoStartSeconds' in update || 'videoEndSeconds' in update || 'playbackMode' in update)) {
    return { error: 'Video playback settings can only be set on video media.' };
  }
  const endAt = update.videoEndSeconds ?? current.videoEndSeconds ?? 0;
  if (endAt > 0 && endAt <= (update.videoStartSeconds ?? current.videoStartSeconds ?? 0)) {
    return { error: 'Video end position must be after its start position.' };
  }
  return { update };
}

export async function PATCH(req, { params }) {
  try {
    const D = await db();
    const admin = await requireAdminOrSubAdmin(req, D);
    if (!admin) return json({ error: 'forbidden' }, 403);
    const { id } = await params;
    if(!validLandingMediaId(id))return json({error:'Media not found'},404);
    const collection = D.collection(LANDING_MEDIA_COLLECTION);
    const current = await collection.findOne({ id });
    if (!current) return json({ error: 'Media not found' }, 404);
    if(!current._id||current.uploadPending||current.deletePending||current.replacePending||!validLandingAsset(current,id)||await collection.findOne({id,_id:{$ne:current._id}}))return json({error:'Media requires reconciliation'},409);
    const parsed = validatePatch(await req.json(), current);
    if (parsed.error) return json({ error: parsed.error }, 400);
    if (!Object.keys(parsed.update).length) return json({ error: 'No supported changes were provided.' }, 400);

    parsed.update.updatedAt = new Date();
    const guard={_id:current._id,id,storageKey:current.storageKey,updatedAt:current.updatedAt??null,uploadPending:null,deletePending:null,replacePending:null};
    const changed=await collection.updateOne(guard,{ $set: parsed.update });
    if(changed.matchedCount!==1)return json({error:'Media changed; reload'},409);
    const updated = await collection.findOne({_id:current._id,id,storageKey:current.storageKey,uploadPending:null,deletePending:null,replacePending:null});
    if(!updated)return json({error:'Media changed; reload'},409);
    const { _id, ...media } = updated;
    return json({ ok: true, media });
  } catch (err) {
    console.error('[landing-media] update failed:', err?.message);
    return json({ error: 'Could not update landing media' }, 500);
  }
}

export async function DELETE(req, { params }) {
  try {
    const D = await db();
    const admin = await requireAdminOrSubAdmin(req, D);
    if (!admin) return json({ error: 'forbidden' }, 403);
    const { id } = await params;
    if(!validLandingMediaId(id))return json({error:'Media not found'},404);
    const collection = D.collection(LANDING_MEDIA_COLLECTION);
    const media = await collection.findOne({ id });
    if (!media) return json({ error: 'Media not found' }, 404);
    if(!media._id||media.uploadPending||media.deletePending||media.replacePending||media.retainedReplacementObject||!validLandingAsset(media,id)||await collection.findOne({id,_id:{$ne:media._id}})||await collection.findOne({storageKey:media.storageKey,_id:{$ne:media._id}}))return json({error:'Media requires reconciliation'},409);

    const storage = getLandingMediaStorage();
    // Claim this exact revision before touching storage; failed/ambiguous removal retains evidence.
    const claimedAt=new Date();
    const guard={_id:media._id,id,storageKey:media.storageKey,updatedAt:media.updatedAt??null,uploadPending:null,deletePending:null,replacePending:null,retainedReplacementObject:null};
    const claimed=await collection.updateOne(guard,{$set:{deletePending:claimedAt,isActive:false,updatedAt:claimedAt}});
    if(claimed.matchedCount!==1)return json({error:'Media changed; reload'},409);
    const deleted = await storage.delete(media.storageKey, { ignoreNotFound: true });
    if (!deleted.ok) return json({ error: 'Storage removal requires reconciliation. The inactive library record was retained.' }, 502);
    const result=await collection.deleteOne({_id:media._id,id,storageKey:media.storageKey,deletePending:claimedAt,isActive:false});
    if(result.deletedCount!==1)return json({error:'Media removal requires reconciliation'},409);
    for (const field of ['fallbackMediaId', 'reducedMotionFallbackMediaId']) {
      await D.collection('landing_page_media_settings').updateOne(
        { id: 'global', [field]: id }, { $set: { [field]: '' } }
      );
    }
    return json({ ok: true });
  } catch (err) {
    console.error('[landing-media] delete failed:', err?.message);
    return json({ error: 'Could not delete landing media' }, 500);
  }
}

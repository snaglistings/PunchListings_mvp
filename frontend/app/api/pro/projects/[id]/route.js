import {getUserFromRequest as actorFrom} from '@/lib/jwt';
import {ownedNoteProfile as ownedPrivateProfile} from '@/lib/note-ownership.mjs';
import { db, json, stripPwd } from '@/lib/api-helpers';

const safeProjectImageUrl = (u) => {
  if (typeof u !== 'string') return '';
  const s = u.trim();
  if (!s || s.length > 2048) return '';
  if (s.startsWith('/') && !s.startsWith('//')) return s;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(s)) return s;
  try {
    const parsed = new URL(s);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return s;
  } catch {}
  return '';
};

export async function PUT(req, { params }) {
  try {
    const { id } = await params;
    const body = await req.json();
    const D = await db();
    const proj = await D.collection('pro_projects').findOne({ id });
    if (!proj) return json({ error: 'not found' }, 404);
    if(!proj._id || !await ownedPrivateProfile(D,await actorFrom(req,D),proj.proId))return json({error:'forbidden'},403);
    if(await D.collection('pro_projects').findOne({id,_id:{$ne:proj._id}}))return json({error:'ambiguous project identifier'},409);
    const patch = { updatedAt: new Date() };
    if (body.title !== undefined) patch.title = String(body.title).slice(0, 120);
    if (body.description !== undefined) patch.description = body.description;
    if (body.budget !== undefined) patch.budget = body.budget;
    if (body.actualPrice !== undefined) patch.actualPrice = body.actualPrice;
    if (body.date !== undefined) patch.date = new Date(body.date);
    if (body.address !== undefined) patch.address = body.address;
    if (body.images !== undefined) {
      patch.images = (Array.isArray(body.images) ? body.images : []).slice(0, 8).map(img => ({
        url: safeProjectImageUrl(img?.url),
        before: !!img?.before,
        after: !!img?.after,
        title: typeof img?.title === 'string' ? img.title.slice(0, 120) : '',
        date: img?.date ? new Date(img.date) : null,
        description: typeof img?.description === 'string' ? img.description.slice(0, 500) : '',
      }));
    }
    const result = await D.collection('pro_projects').updateOne({_id:proj._id,id,proId:proj.proId},{ $set: patch });
    if(!result.matchedCount)return json({error:'not found'},404);
    return json({ ok: true, project: stripPwd({ ...proj, ...patch }) });
  } catch (err) {
    console.error('[pro/projects] PUT failed:', err?.message);
    return json({ error: 'Failed to update project' }, 500);
  }
}

export async function DELETE(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const record=await D.collection('pro_projects').findOne({id});
    if(!record||!record._id||!await ownedPrivateProfile(D,await actorFrom(req,D),record.proId))return json({error:'not found'},404);
    if(await D.collection('pro_projects').findOne({id,_id:{$ne:record._id}}))return json({error:'ambiguous project identifier'},409);
    const result = await D.collection('pro_projects').deleteOne({_id:record._id,id,proId:record.proId});
    if(!result.deletedCount)return json({error:'not found'},404);
    return json({ ok: true });
  } catch (err) {
    console.error('[pro/projects] DELETE failed:', err?.message);
    return json({ error: 'Failed to delete project' }, 500);
  }
}

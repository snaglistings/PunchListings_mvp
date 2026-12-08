import {getUserFromRequest as actorFrom} from '@/lib/jwt';
import {ownedNoteProfile as ownedPrivateProfile} from '@/lib/note-ownership.mjs';
import { db, json, stripPwd } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';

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

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const proId = searchParams.get('proId');
    if (!proId) return json([]);
    const D = await db();
    const ownership = await ownedPrivateProfile(D,await actorFrom(req,D),proId);
    if(!ownership)return json({error:'forbidden'},403);
    await D.collection('pro_projects').createIndex({ proId: 1, createdAt: -1 }).catch(() => {});
    const projects = await D.collection('pro_projects').find({ proId: {$in:ownership.identifiers} }).sort({ createdAt: -1 }).toArray();
    return json(projects.map(stripPwd));
  } catch (err) {
    console.error('[pro/projects] GET failed:', err?.message);
    return json({ error: 'Failed to load projects' }, 500);
  }
}

export async function POST(req) {
  try {
    const body = await req.json();
    const { proId, title } = body;
    if (!proId || !title) return json({ error: 'proId and title required' }, 400);
    const now = new Date();
    const project = {
      id: uuidv4(), proId,
      title: String(title).slice(0, 120),
      description: body.description || '',
      budget: body.budget || '',
      actualPrice: body.actualPrice || '',
      date: body.date ? new Date(body.date) : now,
      address: {
        street: body.address?.street || '',
        city: body.address?.city || '',
        state: body.address?.state || '',
        zip: body.address?.zip || '',
      },
      images: (Array.isArray(body.images) ? body.images : []).slice(0, 8).map(img => ({
        url: safeProjectImageUrl(img?.url),
        before: !!img?.before,
        after: !!img?.after,
        title: typeof img?.title === 'string' ? img.title.slice(0, 120) : '',
        date: img?.date ? new Date(img.date) : null,
        description: typeof img?.description === 'string' ? img.description.slice(0, 500) : '',
      })),
      createdAt: now, updatedAt: now,
    };
    const D = await db();
    const ownership = await ownedPrivateProfile(D,await actorFrom(req,D),proId);
    if(!ownership)return json({error:'forbidden'},403);
    project.proId = ownership.profile.id;
    await D.collection('pro_projects').insertOne(project);
    return json({ ok: true, project: stripPwd(project) });
  } catch (err) {
    console.error('[pro/projects] POST failed:', err?.message);
    return json({ error: 'Failed to save project' }, 500);
  }
}

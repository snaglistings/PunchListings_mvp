/**
 * GET  /api/tos               — get TOS version + user's acceptance status
 * POST /api/tos               — record user's acceptance
 */
import { db, json } from '@/lib/api-helpers';
import { getUserFromRequest } from '@/lib/jwt';
import { v4 as uuidv4 } from 'uuid';

const CURRENT_VERSIONS = { tos: '2026-01-01', privacy: '2026-01-01', guidelines: '2026-01-01' };

export async function GET(req) {
  try {
    const D = await db();
    const user = await getUserFromRequest(req, D);
    return json({
      versions: CURRENT_VERSIONS,
      accepted: user ? {
        tos:        user.acceptedTos        || null,
        privacy:    user.acceptedPrivacy    || null,
        guidelines: user.acceptedGuidelines || null,
      } : null,
      needsAcceptance: user ? (
        !user.acceptedTos || !user.acceptedPrivacy
      ) : false,
    });
  } catch (err) { return json({ error: err.message }, 500); }
}

export async function POST(req) {
  try {
    const D = await db();
    const user = await getUserFromRequest(req, D);
    if (!user) return json({ error: 'unauthorized' }, 401);
    const { tos, privacy, guidelines } = await req.json();
    const now = new Date();
    const $set = {};
    if (tos)        $set.acceptedTos        = { at: now, version: CURRENT_VERSIONS.tos };
    if (privacy)    $set.acceptedPrivacy    = { at: now, version: CURRENT_VERSIONS.privacy };
    if (guidelines) $set.acceptedGuidelines = { at: now, version: CURRENT_VERSIONS.guidelines };
    if (!Object.keys($set).length) return json({ error: 'no documents accepted' }, 400);
    await D.collection('users').updateOne({ id: user.id }, { $set });
    return json({ ok: true, accepted: Object.keys($set) });
  } catch (err) { return json({ error: err.message }, 500); }
}

import {getUserFromRequest} from '@/lib/jwt';
import {ownsPro} from '@/lib/core-integrity.mjs';
import { db, json } from '@/lib/api-helpers';

import { fetchPlacesReviews, PlacesError, placesConfig } from '@/lib/google-places-provider.mjs';

export async function POST(req, { params }) {
  try {
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const placeId = typeof body?.placeId === 'string' ? body.placeId.trim() : '';

    const D = await db();
    const pro = await D.collection('pro_profiles').findOne({ id });
    if (!ownsPro(await getUserFromRequest(req,D),pro)) return json({ error: 'not found' }, 404);

    // Permanent copying of third-party reviews and business ownership have not been qualified.
    // No environment flag can bypass this hold. Existing records are left intact.
    if (placesConfig().mode === 'live') throw new PlacesError('PLACES_REVIEW_IMPORT_NOT_QUALIFIED');
    const { mocked } = await fetchPlacesReviews(placeId);
    // A mock is a preview only: synthetic reviews must never enter the review ledger.
    if (mocked) return json({ ok: true, imported: 0, mocked: true, message: 'Synthetic preview only; no reviews saved' });

    // Defense in depth: no non-synthetic import is permitted on this route.
    throw new PlacesError('PLACES_REVIEW_IMPORT_NOT_QUALIFIED');
  } catch (err) {
    if (err instanceof PlacesError) return json({ error: 'Google review import unavailable', code: err.code }, err.status);
    return json({ error: 'Google review import unavailable' }, 500);
  }
}

export async function DELETE(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const pro = await D.collection('pro_profiles').findOne({ id });
    if (!ownsPro(await getUserFromRequest(req,D),pro)) return json({ error: 'not found' }, 404);
    const result = await D.collection('reviews').deleteMany({ proId: id, source: 'google' });
    const all = await D.collection('reviews').find({ proId: id }).toArray();
    const avg = all.length ? all.reduce((s, r) => s + (r.rating || 0), 0) / all.length : 0;
    await D.collection('pro_profiles').updateOne({ id }, { $set: { rating: Math.round(avg * 10) / 10, reviewsCount: all.length } });
    return json({ ok: true, removed: result.deletedCount, totalReviews: all.length, newAvgRating: Math.round(avg * 10) / 10 });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

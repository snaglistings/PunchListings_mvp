import {getUserFromRequest} from '@/lib/jwt';
import {ownsPro} from '@/lib/core-integrity.mjs';
import { db, json } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';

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
    const { mocked, reviews } = await fetchPlacesReviews(placeId);
    // A mock is a preview only: synthetic reviews must never enter the review ledger.
    if (mocked) return json({ ok: true, imported: 0, mocked: true, message: 'Synthetic preview only; no reviews saved' });

    if (!reviews.length) return json({ ok: true, imported: 0, mocked, message: 'No reviews returned for that place' });

    // Avoid re-importing the same Google review (key on author_name + first 60 chars of text)
    const existingGoogle = await D.collection('reviews').find({ proId: id, source: 'google' }).toArray();
    const seen = new Set(existingGoogle.map((r) => `${r.author}|${(r.comment || '').slice(0, 60)}`));

    const docs = [];
    for (const r of reviews) {
      const key = `${r.author_name}|${(r.text || '').slice(0, 60)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      docs.push({
        id: uuidv4(),
        proId: id,
        authorId: null,
        author: r.author_name,
        rating: r.rating,
        comment: r.text || '',
        source: 'google',
        googleProfilePhotoUrl: r.profile_photo_url || '',
        googleTimeRelative: r.time_relative || '',
        googlePlaceId: placeId || null,
        mocked,
        createdAt: new Date()
      });
    }

    if (docs.length) await D.collection('reviews').insertMany(docs);

    // Recompute aggregate rating
    const all = await D.collection('reviews').find({ proId: id }).toArray();
    const avg = all.length ? all.reduce((s, r) => s + (r.rating || 0), 0) / all.length : 0;
    await D.collection('pro_profiles').updateOne({ id }, { $set: { rating: Math.round(avg * 10) / 10, reviewsCount: all.length } });

    return json({ ok: true, imported: docs.length, totalReviews: all.length, newAvgRating: Math.round(avg * 10) / 10, mocked });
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

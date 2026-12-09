import {getUserFromRequest} from '@/lib/jwt';
import {ownsPro} from '@/lib/core-integrity.mjs';
import { db, json } from '@/lib/api-helpers';
import {isLiveProviderAllowed} from '@/lib/provider-safety.mjs';
import { v4 as uuidv4 } from 'uuid';

async function fetchGoogleReviews(placeId, apiKey) {
  const url = `https://maps.googleapis.com/maps/api/place/details/json?place_id=${encodeURIComponent(placeId)}&fields=reviews,rating,user_ratings_total&key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('google api request failed');
  const data = await res.json();
  if (data.status !== 'OK') throw new Error(data.error_message || data.status || 'google api error');
  return (data.result?.reviews || []).map((r) => ({
    author_name: r.author_name,
    rating: r.rating,
    text: r.text,
    profile_photo_url: r.profile_photo_url || '',
    time_relative: r.relative_time_description || ''
  }));
}

export async function POST(req, { params }) {
  try {
    if (!isLiveProviderAllowed()) {
      return json({ error: 'Google review import is disabled in this environment' }, 503);
    }
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const placeId = (body.placeId || '').toString().trim();

    const D = await db();
    const pro = await D.collection('pro_profiles').findOne({ id });
    if (!ownsPro(await getUserFromRequest(req,D),pro)) return json({ error: 'not found' }, 404);

    const apiKey = process.env.GOOGLE_PLACES_API_KEY || '';
    let mocked = false;
    let reviews = [];

    if (apiKey && placeId) {
      try {
        reviews = await fetchGoogleReviews(placeId, apiKey);
      } catch (err) {
        return json({ error: 'Google API error: ' + err.message }, 502);
      }
    } else {
      return json({ error: 'Google review import is not configured or place ID is missing' }, 503);
    }

    if (!reviews.length) return json({ ok: true, imported: 0, mocked, message: 'No reviews returned for that place' });

    // Avoid re-importing the same Google review (key on author_name + first 60 chars of text)
    const existingGoogle = await D.collection('reviews').find({ proId: id, source: 'google' }).toArray();
    const seen = new Set(existingGoogle.map((r) => `${r.author}|${(r.comment || '').slice(0, 60)}`));

    const docs = [];
    for (const r of reviews) {
      const key = `${r.author_name}|${(r.text || '').slice(0, 60)}`;
      if (seen.has(key)) continue;
      docs.push({
        id: uuidv4(),
        proId: id,
        authorId: null,
        author: r.author_name,
        rating: Number(r.rating) || 5,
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
    console.error('[google-reviews-import] POST failed:', err?.message);
    return json({ error: 'Failed to import Google reviews' }, 500);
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

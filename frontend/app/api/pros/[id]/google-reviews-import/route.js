import { db, json } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';
import { assertLiveProviderAllowed } from '@/lib/provider-safety.mjs';

// MOCK Google reviews used when GOOGLE_PLACES_API_KEY env var is not set.
// In production, set GOOGLE_PLACES_API_KEY and the route will fetch real reviews.
const MOCK_GOOGLE_REVIEWS = [
  { author_name: 'Sarah K.', rating: 5, text: 'Showed up on time, fixed the issue in under an hour, and cleaned up after. Honestly the smoothest service call I\'ve ever had.', profile_photo_url: 'https://i.pravatar.cc/120?img=11', time_relative: '2 weeks ago' },
  { author_name: 'Marcus T.', rating: 5, text: 'Pricing was fair, communication was great. They walked me through what they were doing and gave me tips for next time.', profile_photo_url: 'https://i.pravatar.cc/120?img=12', time_relative: '1 month ago' },
  { author_name: 'Priya R.', rating: 4, text: 'Solid work overall. Took a bit longer than estimated but the result is excellent and they came back to address a minor follow-up at no charge.', profile_photo_url: 'https://i.pravatar.cc/120?img=13', time_relative: '2 months ago' },
  { author_name: 'James W.', rating: 5, text: 'Have used them three times now. Always professional, always thorough. Highly recommend.', profile_photo_url: 'https://i.pravatar.cc/120?img=14', time_relative: '3 months ago' },
  { author_name: 'Lin H.', rating: 5, text: 'Saved me from a small disaster. Responsive over text, gave me a clear quote up front, and stuck to it.', profile_photo_url: 'https://i.pravatar.cc/120?img=15', time_relative: '4 months ago' }
];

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
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const placeId = (body.placeId || '').toString().trim();

    const D = await db();
    const pro = await D.collection('pro_profiles').findOne({ id });
    if (!pro) return json({ error: 'pro not found' }, 404);

    const apiKey = process.env.GOOGLE_PLACES_API_KEY || '';
    let mocked = false;
    let reviews = [];

    if (apiKey && placeId) {
      assertLiveProviderAllowed('Google Places');
      try {
        reviews = await fetchGoogleReviews(placeId, apiKey);
      } catch (err) {
        return json({ error: 'Google API error: ' + err.message }, 502);
      }
    } else {
      // Demo / no API key configured — use clearly-labelled MOCKED data
      mocked = true;
      reviews = MOCK_GOOGLE_REVIEWS;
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
    return json({ error: err.message }, 500);
  }
}

export async function DELETE(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const result = await D.collection('reviews').deleteMany({ proId: id, source: 'google' });
    const all = await D.collection('reviews').find({ proId: id }).toArray();
    const avg = all.length ? all.reduce((s, r) => s + (r.rating || 0), 0) / all.length : 0;
    await D.collection('pro_profiles').updateOne({ id }, { $set: { rating: Math.round(avg * 10) / 10, reviewsCount: all.length } });
    return json({ ok: true, removed: result.deletedCount, totalReviews: all.length, newAvgRating: Math.round(avg * 10) / 10 });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

import { getUserFromRequest } from '@/lib/jwt';
import { ownsPro } from '@/lib/core-integrity.mjs';
import { db, json } from '@/lib/api-helpers';
import { readOAuthJson } from '@/lib/google-oauth-state.mjs';
import {
  PlacesError, fetchPlacesReviews, placesConfig, toPlacesErrorResponse,
} from '@/lib/google-places-provider.mjs';

function privateJson(body, status = 200) {
  const response = json(body, status);
  response.headers?.set?.('Cache-Control', 'no-store');
  return response;
}

export async function POST(req, { params }) {
  try {
    placesConfig();
  } catch (error) {
    const result = toPlacesErrorResponse(error);
    return privateJson(result.body, result.status);
  }
  try {
    const { id } = await params;
    const body = await readOAuthJson(req, 1024);
    const D = await db();
    const user = await getUserFromRequest(req, D);
    const profile = await D.collection('pro_profiles').findOne({ id });
    if (!ownsPro(user, profile)) return privateJson({ error: 'not found' }, 404);
    const result = await fetchPlacesReviews(body.placeId, {
      accountId: user.id,
      D,
    });
    // Places review data is transient. It is never added to native reviews or
    // profile aggregates, and this response is explicitly non-cacheable.
    return privateJson({ ok: true, ...result });
  } catch (error) {
    const result = toPlacesErrorResponse(error);
    return privateJson(result.body, result.status);
  }
}

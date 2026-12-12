import { getUserFromRequest } from '@/lib/jwt';
import { db, json } from '@/lib/api-helpers';
import { readOAuthJson } from '@/lib/google-oauth-state.mjs';
import { placesConfig, searchPlaces, toPlacesErrorResponse } from '@/lib/google-places-provider.mjs';

function privateJson(body, status = 200) {
  const response = json(body, status);
  response.headers?.set?.('Cache-Control', 'no-store');
  return response;
}

export async function POST(req) {
  try {
    placesConfig();
    const body = await readOAuthJson(req, 1024);
    if (typeof body.query !== 'string' || !['address', 'business'].includes(body.kind)) {
      return privateJson({ error: 'PLACES_INVALID_QUERY', code: 'PLACES_INVALID_QUERY' }, 400);
    }
    const D = await db();
    const user = await getUserFromRequest(req, D);
    if (!user || !['client', 'pro'].includes(user.role)) {
      return privateJson({ error: 'Authentication required' }, 401);
    }
    const result = await searchPlaces(body.query, {
      kind: body.kind,
      accountId: user.id,
      D,
    });
    return privateJson({ ok: true, ...result });
  } catch (error) {
    const result = toPlacesErrorResponse(error);
    return privateJson(result.body, result.status);
  }
}

import {getUserFromRequest} from '@/lib/jwt';
import {ownedProfile} from '@/lib/core-integrity.mjs';
import { db, json } from '@/lib/api-helpers';

import { fetchPlacesReviews, PlacesError, placesConfig } from '@/lib/google-places-provider.mjs';

export async function POST(req, { params }) {
  try {
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const placeId = typeof body?.placeId === 'string' ? body.placeId.trim() : '';

    const D = await db();
    const pro = await ownedProfile(D,await getUserFromRequest(req,D),id);
    if (!pro||pro.id!==id) return json({ error: 'not found' }, 404);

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
    const pro = await ownedProfile(D,await getUserFromRequest(req,D),id);
    if (!pro||pro.id!==id) return json({ error: 'not found' }, 404);
    // Legacy imports lack an independently verified owner/document binding.
    // Deleting them would also race the monotonic completed-job summary recovery.
    // Preserve all original reviews and summary values pending reconciliation.
    return json({error:'Historical Google review removal requires verified attribution and review-summary reconciliation',code:'LEGACY_REVIEW_RECONCILIATION_REQUIRED'},409);
  } catch (err) {
    return json({ error: 'Review operation unavailable' }, 500);
  }
}

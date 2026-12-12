import { db, json } from '@/lib/api-helpers';
import { requireAdmin } from '@/lib/rbac';
import { placesUsageDiagnostics } from '@/lib/google-places-usage.mjs';

export async function GET(req) {
  try {
    const D = await db();
    const actor = await requireAdmin(req, D);
    if (!actor) return json({ error: 'Forbidden' }, 403);
    const date = new URL(req.url).searchParams.get('day') || undefined;
    return json({ ok: true, ...(await placesUsageDiagnostics(D, { day: date })) });
  } catch {
    return json({ error: 'PLACES_DIAGNOSTICS_UNAVAILABLE' }, 503);
  }
}

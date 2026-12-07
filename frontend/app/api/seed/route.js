import { json } from '@/lib/api-helpers';
import { getDb } from '@/lib/mongodb';
import { getUserFromRequest } from '@/lib/jwt';

// Demo initialization is a one-time internal bootstrap, never an HTTP reset.
export async function POST(req) {
  const D = await getDb();
  const user = await getUserFromRequest(req, D);
  if (!user || user.role !== 'admin') return json({ error: 'admin only' }, 403);
  return json({error:'Database reset is disabled; use a fresh isolated demo database'},409);
}

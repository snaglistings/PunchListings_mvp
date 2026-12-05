import { db, json } from '@/lib/api-helpers';
import { seedDatabase } from '@/lib/seed';
import { getUserFromRequest } from '@/lib/jwt';

export async function POST(req) {
  const D = await db();
  const user = await getUserFromRequest(req, D);
  if (!user || user.role !== 'admin') return json({ error: 'admin only' }, 403);
  await seedDatabase(D);
  return json({ ok: true, seeded: true });
}

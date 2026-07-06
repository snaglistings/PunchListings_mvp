import { db, json } from '@/lib/api-helpers';
import { seedDatabase } from '@/lib/seed';
export async function POST() {
  const D = await db();
  await seedDatabase(D);
  return json({ ok: true, seeded: true });
}

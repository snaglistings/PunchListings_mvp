import { json } from '@/lib/api-helpers';

// Credits must only be granted through verified payment processing.
export async function POST() {
  return json({ error: 'Direct credit purchases are disabled. Use Stripe checkout.' }, 410);
}

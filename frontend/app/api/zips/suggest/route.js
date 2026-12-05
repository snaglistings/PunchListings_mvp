import { json } from '@/lib/api-helpers';
import { suggestZips } from '@/lib/zips';
export async function GET(req) {
  const { searchParams } = new URL(req.url);
  return json(suggestZips(searchParams.get('q') || ''));
}

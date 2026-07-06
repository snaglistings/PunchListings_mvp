import { json } from '@/lib/api-helpers';
import { lookupZip } from '@/lib/zips';
export async function GET(req) {
  const { searchParams } = new URL(req.url);
  const zip = searchParams.get('zip');
  const info = lookupZip(zip);
  return json(info ? { zip, ...info } : null);
}

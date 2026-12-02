import { NextResponse } from 'next/server';
import { db } from '@/lib/api-helpers';
import { requireAdmin } from '@/lib/rbac';
export async function GET(req) {
  const D = await db();
  if (!await requireAdmin(req,D)) return NextResponse.json({error:'forbidden'},{status:403});
  const logs = await D.collection('transactional_email_logs').find({}, {projection:{template:1,status:1,attempts:1,createdAt:1,updatedAt:1,providerId:1,httpStatus:1}}).sort({createdAt:-1}).limit(100).toArray();
  return NextResponse.json({logs},{headers:{'Cache-Control':'no-store'}});
}

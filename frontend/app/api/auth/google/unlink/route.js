import bcrypt from 'bcryptjs';
import {db} from '@/lib/api-helpers';
import {getSessionUser,clearAuthCookies} from '@/lib/jwt';
import {withGoogleRegistrationTransaction} from '@/lib/mongodb';
import {createGoogleUnlinkHandler} from '@/lib/google-unlink.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function POST(req){
  return createGoogleUnlinkHandler({getDb:db,getSessionUser,comparePassword:(p,h)=>bcrypt.compare(p,h),transaction:withGoogleRegistrationTransaction,clearCookies:clearAuthCookies})(req);
}

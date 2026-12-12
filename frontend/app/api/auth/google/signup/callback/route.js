import { db } from '@/lib/api-helpers';
import { getSessionUser } from '@/lib/jwt';
import { withGoogleRegistrationTransaction } from '@/lib/mongodb';
import { redeemReferral } from '@/lib/referral-ledger.mjs';
import { ZIPS, ATLANTA_CENTER } from '@/lib/zips';
import { createGoogleSignupHandlers } from '@/lib/google-signup-handlers.mjs';
import { issueGoogleAuthCookies } from '@/lib/google-auth-session.mjs';
import bcrypt from 'bcryptjs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const handlers = createGoogleSignupHandlers({
  getDb: db,
  getSessionUser,
  hashPassword: (value) => bcrypt.hash(value, 10),
  transaction: withGoogleRegistrationTransaction,
  locationForZip: (zip) => {
    const location = ZIPS[zip] || ATLANTA_CENTER;
    return { lat: location.lat || ATLANTA_CENTER.lat, lng: location.lng || ATLANTA_CENTER.lng };
  },
  redeemReferral,
  issueCookies: issueGoogleAuthCookies,
});
export const GET = handlers.callback;

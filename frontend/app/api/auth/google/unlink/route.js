import bcrypt from 'bcryptjs';
import { db } from '@/lib/api-helpers';
import { getSessionUser, clearAuthCookies } from '@/lib/jwt';
import { withGoogleRegistrationTransaction } from '@/lib/mongodb';
import { createGoogleUnlinkHandler } from '@/lib/google-unlink.mjs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const POST = createGoogleUnlinkHandler({
  getDb: db,
  getSessionUser,
  comparePassword: (password, hash) => bcrypt.compare(password, hash),
  transaction: withGoogleRegistrationTransaction,
  clearCookies: clearAuthCookies,
});

import bcrypt from 'bcryptjs';
import { db } from '@/lib/api-helpers';
import { getSessionUser } from '@/lib/jwt';
import { withGoogleRegistrationTransaction } from '@/lib/mongodb';
import { createGoogleLinkHandlers } from '@/lib/google-link-handlers.mjs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const handlers = createGoogleLinkHandlers({
  getDb: db, getSessionUser, comparePassword: (password, hash) => bcrypt.compare(password, hash),
  transaction: withGoogleRegistrationTransaction,
});
export const GET = handlers.callback;

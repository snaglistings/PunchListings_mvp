import { db } from '@/lib/api-helpers';
import { getSessionUser } from '@/lib/jwt';
import { createGoogleBusinessProfileHandlers } from '@/lib/google-business-profile-handlers.mjs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const handlers = createGoogleBusinessProfileHandlers({ getDb: db, getSessionUser });
export const POST = handlers.disconnect;

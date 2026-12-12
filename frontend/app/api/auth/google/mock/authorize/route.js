import { db } from '@/lib/api-helpers';
import { createGoogleMockAuthorizationHandler } from '@/lib/google-mock-handlers.mjs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const GET = createGoogleMockAuthorizationHandler({ getDb: db });

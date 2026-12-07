import {db} from '@/lib/api-helpers';
import {getSessionUser} from '@/lib/jwt';
import {createBusinessOAuthHandlers} from '@/lib/google-business-oauth-handlers.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(req){return createBusinessOAuthHandlers({getDb:db,getSessionUser}).callback(req);}

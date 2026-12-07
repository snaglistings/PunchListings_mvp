import bcrypt from 'bcryptjs';
import {db} from '@/lib/api-helpers';
import {getSessionUser} from '@/lib/jwt';
import {createGoogleLinkHandlers} from '@/lib/google-link-handlers.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(req){
  return createGoogleLinkHandlers({getDb:db,getSessionUser,comparePassword:(password,hash)=>bcrypt.compare(password,hash)}).callback(req);
}

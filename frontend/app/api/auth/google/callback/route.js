import {db} from '@/lib/api-helpers';
import {getSessionUser,signAccessToken,signRefreshToken,buildAuthCookies} from '@/lib/jwt';
import {createGoogleLoginHandlers} from '@/lib/google-login-handlers.mjs';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(req){
  return createGoogleLoginHandlers({getDb:db,getSessionUser,issueCookies:user=>buildAuthCookies(signAccessToken(user,{bindRecord:true}),signRefreshToken(user,{bindRecord:true}))}).callback(req);
}

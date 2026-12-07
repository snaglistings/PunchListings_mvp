import bcrypt from 'bcryptjs';
import {db} from '@/lib/api-helpers';
import {getSessionUser,signAccessToken,signRefreshToken,buildAuthCookies} from '@/lib/jwt';
import {withGoogleRegistrationTransaction} from '@/lib/mongodb';
import {redeemReferral} from '@/lib/referral-ledger.mjs';
import {ZIPS,ATLANTA_CENTER} from '@/lib/zips';
import {createGoogleSignupHandlers} from '@/lib/google-signup-handlers.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(req){
  return createGoogleSignupHandlers({getDb:db,getSessionUser,hashPassword:p=>bcrypt.hash(p,10),transaction:withGoogleRegistrationTransaction,locationForZip:zip=>ZIPS[zip]||ATLANTA_CENTER,redeem:redeemReferral,issueCookies:u=>buildAuthCookies(signAccessToken(u,{bindRecord:true}),signRefreshToken(u,{bindRecord:true}))}).callback(req);
}

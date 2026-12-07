import {googleLoginConfig} from '@/lib/google-login-handlers.mjs';
export const dynamic='force-dynamic';
export const runtime='nodejs';
export async function GET(){
  let enabled=false;try{enabled=!!googleLoginConfig();}catch{}
  return Response.json({loginEnabled:enabled,signupEnabled:false},{headers:{'Cache-Control':'private, no-store'}});
}

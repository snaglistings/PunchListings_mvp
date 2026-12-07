import {googleLinkConfig} from '@/lib/google-link-handlers.mjs';
import {googleLoginConfig} from '@/lib/google-login-handlers.mjs';
export const dynamic='force-dynamic';
export const runtime='nodejs';
export async function GET(){
  let enabled=false;try{enabled=!!googleLoginConfig();}catch{}
  let linkEnabled=false;try{linkEnabled=!!googleLinkConfig();}catch{}
  return Response.json({loginEnabled:enabled,linkEnabled,signupEnabled:false},{headers:{'Cache-Control':'private, no-store'}});
}

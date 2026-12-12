export function passwordResetOrigin(value,environment){
 if(typeof value!=='string'||!value.trim())return null;
 try{
  const u=new URL(value);
  if(u.username||u.password||u.search||u.hash||u.pathname!=='/')return null;
  if(u.protocol==='https:')return u.origin;
  if(environment!=='production'&&u.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname))return u.origin;
 }catch{}
 return null;
}

// Exact loopback exception for disposable production-mode acceptance only.
export function documentLinkOrigin(value,environment,env=process.env){
 const trusted=passwordResetOrigin(value,environment);
 if(trusted)return trusted;
 const isolatedOrigins=['http://127.0.0.1:5000','http://127.0.0.1:5001'];
 if(isolatedOrigins.includes(value)&&env.APP_ENV==='isolated'&&env.APP_ORIGIN===value&&env.CONFIRM_ISOLATED_STAGING==='true'&&/^policy_staging_[A-Za-z0-9_]+$/.test(env.DB_NAME||'')&&env.MONGO_URL===`mongodb://127.0.0.1:42491/${env.DB_NAME}`&&env.TWILIO_MODE==='mock'&&env.SMS_LIVE_APPROVED==='false'&&!env.RESEND_API_KEY)return value;
 return null;
}

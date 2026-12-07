// Pure, non-connecting pre-activation review. This is not a readiness probe,
 // provider qualification, provisioning command or authorization to start.
import {runtimeDatabaseConfig} from './database-config.mjs';
import {passwordResetOrigin} from './password-reset-origin.mjs';
const credentials=['RESEND_API_KEY','STRIPE_API_KEY','STRIPE_SECRET_KEY','STRIPE_WEBHOOK_SECRET','NEXT_PUBLIC_STRIPE_PK','TWILIO_AUTH_TOKEN','TWILIO_ACCOUNT_SID','GROQ_API_KEY','GOOGLE_PLACES_API_KEY','GOOGLE_OAUTH_CLIENT_SECRET','GOOGLE_BUSINESS_CLIENT_SECRET','OPENAI_API_KEY','GOOGLE_AI_API_KEY','EMERGENT_LLM_KEY','VAPID_PRIVATE_KEY'];
const approvals=['EMAIL_PROVIDER_ENABLED','TRANSACTIONAL_EMAIL_ENABLED','ACCOUNT_EMAIL_ENABLED','SMS_LIVE_APPROVED','GROQ_ENABLED','GROQ_LIVE_APPROVED','GOOGLE_PLACES_ENABLED','GOOGLE_PLACES_LIVE_APPROVED','GOOGLE_OAUTH_LIVE_APPROVED','GOOGLE_BUSINESS_OAUTH_LIVE_APPROVED','GOOGLE_BUSINESS_CONNECT_APPROVED'];
export function preactivationReview(env,expectedRevision){
 const checks=[];
 const check=(id,ok)=>checks.push({id,pass:!!ok});
 check('managed-environment', ['staging','production'].includes(env.APP_ENV)&&env.NODE_ENV==='production');
 check('no-disposable-override',!env.CONFIRM_ISOLATED_STAGING||env.CONFIRM_ISOLATED_STAGING==='false');
 let dbOK=false;
 try{dbOK=runtimeDatabaseConfig(env).managed;}catch{}
 check('database-config-shape-and-staging-manifest',dbOK);
 const origin=passwordResetOrigin(env.APP_ORIGIN,'production');
 check('canonical-https-origin',!!origin&&origin===env.APP_ORIGIN);
 check('single-explicit-cors-origin',!!origin&&env.CORS_ORIGINS===origin);
 check('jwt-secret-minimum',typeof env.JWT_SECRET==='string'&&env.JWT_SECRET.length>=32&&!/fixture|changeme|example|placeholder/i.test(env.JWT_SECRET));
 check('declared-revision',/^[0-9a-f]{40}$/.test(expectedRevision??'')&&env.PUNCHLISTINGS_BUILD_SHA===expectedRevision);
 check('provider-credentials-absent',credentials.every(k=>!env[k]));
 check('provider-activation-disabled',approvals.every(k=>!env[k]||env[k]==='false'));
 check('cashapp-disabled',!env.STRIPE_ENABLE_CASHAPP||env.STRIPE_ENABLE_CASHAPP==='0');
 check('optional-modes-disabled',env.TWILIO_MODE==='mock'&&env.SMS_LIVE_APPROVED==='false'&&(!env.GOOGLE_OAUTH_MODE||env.GOOGLE_OAUTH_MODE==='disabled')&&(!env.GOOGLE_PLACES_MODE||env.GOOGLE_PLACES_MODE==='disabled'));
 check('no-isolated-media-mode',env.LANDING_MEDIA_STORAGE_MODE!=='isolated-local');
 return {scope:'preactivation-config-only',pass:checks.every(c=>c.pass),checks,notVerified:['database connectivity or identity marker','secret entropy or cross-environment uniqueness','compiled/deployed revision','provider authorization','runtime readiness','owner approval']};
}

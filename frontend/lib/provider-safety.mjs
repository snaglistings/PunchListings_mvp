const LIVE_PROVIDER_KEYS = [
  'RESEND_API_KEY',
  'STRIPE_API_KEY',
  'STRIPE_SECRET_KEY',
  'STRIPE_WEBHOOK_SECRET',
  'TWILIO_ACCOUNT_SID',
  'TWILIO_AUTH_TOKEN',
  'OPENAI_API_KEY',
  'GROQ_API_KEY',
  'GOOGLE_AI_API_KEY',
  'GOOGLE_PLACES_API_KEY',
  'GOOGLE_OAUTH_CLIENT_ID',
  'GOOGLE_OAUTH_CLIENT_SECRET',
  'GOOGLE_BUSINESS_CLIENT_ID',
  'GOOGLE_BUSINESS_CLIENT_SECRET',
  'GOOGLE_BUSINESS_TOKEN_ENCRYPTION_KEY',
  'EMERGENT_LLM_KEY',
  'LANDING_MEDIA_BUCKET_ID',
  'PRODUCTION_LANDING_MEDIA_BUCKET_ID',
  'NEXT_PUBLIC_STRIPE_PK',
  'VAPID_PRIVATE_KEY',
];

export function isLiveProviderAllowed(env = process.env) {
  const mode = env.APP_ENV || (env.NODE_ENV === 'development' ? 'development' : '');
  return mode === 'development' || mode === 'production';
}

export function assertLiveProviderAllowed(provider, env = process.env) {
  if (!isLiveProviderAllowed(env)) {
    throw new Error(`${provider} provider operations are disabled in this environment`);
  }
}

export function configuredLiveProviderKeys(env = process.env) {
  return LIVE_PROVIDER_KEYS.filter((key) => Boolean(env[key]));
}

// The staging workspace has its own Groq credential, but Groq remains disabled
// until the separate provider qualification is approved. The shared credential
// must not be required or selected by staging runtime configuration.
export function hasIsolatedStagingGroqConfiguration(env = process.env) {
  const dedicatedKey = env['PunchListings-Staging-Groq'] || env['PunchListings_Staging_Groq'];
  return typeof dedicatedKey === 'string' && Boolean(dedicatedKey.trim()) &&
    env.GROQ_ENABLED === 'false' &&
    env.GROQ_LIVE_APPROVED === 'false';
}

/**
 * Fail-closed preflight and isolated-transport qualification helpers for
 * Stripe test-mode (PROD-05), Resend designated inbox (PROD-06), and separate
 * Object Storage bucket (PROD-07). Never activates providers or sends live
 * network requests unless an explicit caller-supplied transport is invoked.
 */

const VALID_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function verifiedSenderDomain(value) {
  if (typeof value !== 'string' || value.length > 320 || /[\r\n]/.test(value)) return null;
  let address = value;
  if (value.includes('<') || value.includes('>')) {
    const open = value.indexOf('<');
    const close = value.indexOf('>');
    if (
      open <= 0 ||
      close !== value.length - 1 ||
      open >= close ||
      value.indexOf('<', open + 1) !== -1 ||
      value.indexOf('>', close + 1) !== -1 ||
      !value.slice(0, open).trim()
    ) return null;
    address = value.slice(open + 1, close);
  }
  if (!VALID_EMAIL.test(address)) return null;
  return address.split('@')[1];
}

export function validateStripeTestQualification(env = process.env) {
  if (env.CONFIRM_STRIPE_TEST_QUALIFICATION !== 'true') {
    throw new Error('Explicit CONFIRM_STRIPE_TEST_QUALIFICATION=true required');
  }
  const key = (env.STRIPE_API_KEY || '').trim();
  const webhookSecret = (env.STRIPE_WEBHOOK_SECRET || '').trim();
  if (!key.startsWith('sk_test_')) {
    throw new Error('Stripe qualification strictly requires a test-mode key (sk_test_*)');
  }
  if (!webhookSecret.startsWith('whsec_') || webhookSecret.length < 16) {
    throw new Error('Stripe qualification requires a valid test webhook secret (whsec_*)');
  }
  if (env.STRIPE_ENABLE_CASHAPP === '1') {
    throw new Error('Cash App must remain disabled during initial Stripe test qualification');
  }
  return {
    provider: 'stripe',
    mode: 'test',
    cashAppEnabled: false,
    status: 'preflight-ready',
  };
}

export function validateResendInboxQualification(env = process.env) {
  if (env.CONFIRM_RESEND_INBOX_QUALIFICATION !== 'true') {
    throw new Error('Explicit CONFIRM_RESEND_INBOX_QUALIFICATION=true required');
  }
  if (env.EMAIL_PROVIDER_ENABLED !== 'true') {
    throw new Error('EMAIL_PROVIDER_ENABLED must be true for Resend qualification');
  }
  const key = (env.RESEND_API_KEY || '').trim();
  const from = (env.RESEND_FROM_EMAIL || '').trim();
  const recipient = (env.QUALIFICATION_DESIGNATED_RECIPIENT || '').trim();
  if (!key.startsWith('re_') || key.length < 12) {
    throw new Error('Resend qualification requires a restricted Resend API key');
  }
  const senderDomain = verifiedSenderDomain(from);
  if (!senderDomain) {
    throw new Error('Resend qualification requires a valid verified RESEND_FROM_EMAIL');
  }
  if (!VALID_EMAIL.test(recipient)) {
    throw new Error('Resend qualification requires an explicit QUALIFICATION_DESIGNATED_RECIPIENT');
  }
  return {
    provider: 'resend',
    senderDomain,
    designatedRecipient: recipient,
    status: 'preflight-ready',
  };
}

export function validateObjectStorageQualification(env = process.env) {
  if (env.CONFIRM_OBJECT_STORAGE_QUALIFICATION !== 'true') {
    throw new Error('Explicit CONFIRM_OBJECT_STORAGE_QUALIFICATION=true required');
  }
  const bucketId = (env.PRODUCTION_LANDING_MEDIA_BUCKET_ID || '').trim();
  if (!bucketId || bucketId.length < 4 || /\s/.test(bucketId)) {
    throw new Error('Separate Object Storage qualification requires explicit PRODUCTION_LANDING_MEDIA_BUCKET_ID');
  }
  if (env.LANDING_MEDIA_BUCKET_ID && bucketId === env.LANDING_MEDIA_BUCKET_ID.trim()) {
    throw new Error('Production Object Storage bucket must be separate from the current application bucket');
  }
  if (env.LANDING_MEDIA_STORAGE_MODE === 'isolated-local') {
    throw new Error('Clear LANDING_MEDIA_STORAGE_MODE=isolated-local before bucket qualification');
  }
  return {
    provider: 'replit-object-storage',
    bucketConfigured: true,
    status: 'preflight-ready',
  };
}

export function validateObjectStorageTestQualification(env = process.env) {
  if (env.CONFIRM_OBJECT_STORAGE_QUALIFICATION !== 'true') {
    throw new Error('Explicit CONFIRM_OBJECT_STORAGE_QUALIFICATION=true required');
  }
  if (env.APP_ENV !== 'development') {
    throw new Error('Object Storage test qualification is development-only');
  }
  const bucketId = (env.OBJECT_STORAGE_TEST_BUCKET_ID || '').trim();
  if (!bucketId || bucketId.length < 4 || /\s/.test(bucketId)) {
    throw new Error('A dedicated OBJECT_STORAGE_TEST_BUCKET_ID is required');
  }
  for (const key of ['LANDING_MEDIA_BUCKET_ID', 'PRODUCTION_LANDING_MEDIA_BUCKET_ID']) {
    const configuredBucket = (env[key] || '').trim();
    if (configuredBucket && bucketId === configuredBucket) {
      throw new Error('Object Storage test bucket must be separate from app and production media buckets');
    }
  }
  if (env.LANDING_MEDIA_STORAGE_MODE === 'isolated-local') {
    throw new Error('Clear LANDING_MEDIA_STORAGE_MODE=isolated-local before bucket qualification');
  }
  return {
    provider: 'replit-object-storage',
    bucketConfigured: true,
    mode: 'dedicated-non-production-test',
    status: 'preflight-ready',
  };
}

export function validateObjectStorageDefaultTestEnvironment(env = process.env) {
  const qualification = validateObjectStorageTestQualification(env);
  const productionBucketId = (env.PRODUCTION_LANDING_MEDIA_BUCKET_ID || '').trim();

  if (env.NODE_ENV === 'production') {
    throw new Error('Object Storage default-bucket testing is not allowed in production');
  }
  if (env.LANDING_MEDIA_BUCKET_ID) {
    throw new Error('LANDING_MEDIA_BUCKET_ID must be unset to test default bucket discovery');
  }
  if (!productionBucketId || productionBucketId.length < 4 || /\s/.test(productionBucketId)) {
    throw new Error('A separate PRODUCTION_LANDING_MEDIA_BUCKET_ID is required for default-bucket safety');
  }

  return {
    ...qualification,
    mode: 'default-bucket-discovery-test',
    status: 'environment-ready',
  };
}

export function validateObjectStorageDefaultTestQualification(env = process.env, defaultBucketId) {
  const qualification = validateObjectStorageDefaultTestEnvironment(env);
  const testBucketId = (env.OBJECT_STORAGE_TEST_BUCKET_ID || '').trim();
  if (typeof defaultBucketId !== 'string' || defaultBucketId.trim() !== testBucketId) {
    throw new Error('Replit default bucket must match the dedicated Object Storage test bucket');
  }
  return {
    ...qualification,
    status: 'preflight-ready',
  };
}

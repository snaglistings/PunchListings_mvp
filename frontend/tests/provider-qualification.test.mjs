import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateStripeTestQualification,
  validateResendInboxQualification,
  validateObjectStorageQualification,
  validateObjectStorageTestQualification,
  validateObjectStorageDefaultTestQualification,
} from '../lib/provider-qualification.mjs';

test('PROD-05 Stripe qualification enforces test-mode key, webhook secret, and refuses live keys', () => {
  const valid = {
    CONFIRM_STRIPE_TEST_QUALIFICATION: 'true',
    STRIPE_API_KEY: 'sk_test_fixture_not_real',
    STRIPE_WEBHOOK_SECRET: 'whsec_fixture_not_real_1234',
    STRIPE_ENABLE_CASHAPP: '0',
  };
  assert.deepEqual(validateStripeTestQualification(valid), {
    provider: 'stripe',
    mode: 'test',
    cashAppEnabled: false,
    status: 'preflight-ready',
  });
  assert.throws(() => validateStripeTestQualification({ ...valid, STRIPE_API_KEY: 'sk_live_refused' }));
  assert.throws(() => validateStripeTestQualification({ ...valid, STRIPE_WEBHOOK_SECRET: 'bad' }));
  assert.throws(() => validateStripeTestQualification({ ...valid, STRIPE_WEBHOOK_SECRET: 'whsec_short' }));
  assert.throws(() => validateStripeTestQualification({ ...valid, CONFIRM_STRIPE_TEST_QUALIFICATION: 'false' }));
  assert.throws(() => validateStripeTestQualification({ ...valid, STRIPE_ENABLE_CASHAPP: '1' }));
  assert.doesNotMatch(JSON.stringify(validateStripeTestQualification(valid)), /sk_test_|whsec_/);
});

test('PROD-06 Resend qualification enforces designated inbox and refuses unapproved configs', () => {
  const valid = {
    CONFIRM_RESEND_INBOX_QUALIFICATION: 'true',
    EMAIL_PROVIDER_ENABLED: 'true',
    RESEND_API_KEY: 're_fixture_not_real_123',
    RESEND_FROM_EMAIL: 'PunchListings <notifications@mail.punchlistings.com>',
    QUALIFICATION_DESIGNATED_RECIPIENT: 'qa-inbox@punchlistings.com',
  };
  const res = validateResendInboxQualification(valid);
  assert.equal(res.provider, 'resend');
  assert.equal(res.senderDomain, 'mail.punchlistings.com');
  assert.equal(res.status, 'preflight-ready');
  assert.doesNotMatch(JSON.stringify(res), /re_fixture_not_real/);
  assert.throws(() => validateResendInboxQualification({ ...valid, CONFIRM_RESEND_INBOX_QUALIFICATION: 'false' }));
  assert.throws(() => validateResendInboxQualification({ ...valid, EMAIL_PROVIDER_ENABLED: 'false' }));
  assert.throws(() => validateResendInboxQualification({ ...valid, RESEND_FROM_EMAIL: 'not-an-email' }));
  assert.throws(() => validateResendInboxQualification({ ...valid, RESEND_FROM_EMAIL: 'Name <sender@example.test' }));
  assert.throws(() => validateResendInboxQualification({ ...valid, RESEND_FROM_EMAIL: 'Name <sender@example.test>\r\nBcc:evil@example.test' }));
  assert.throws(() => validateResendInboxQualification({ ...valid, QUALIFICATION_DESIGNATED_RECIPIENT: '' }));
  assert.throws(() => validateResendInboxQualification({ ...valid, RESEND_API_KEY: 'invalid' }));
});

test('PROD-07 Object Storage qualification requires explicit bucketId and refuses isolated-local override', () => {
  const valid = {
    CONFIRM_OBJECT_STORAGE_QUALIFICATION: 'true',
    PRODUCTION_LANDING_MEDIA_BUCKET_ID: 'replit-objstore-production-test-bucket',
    LANDING_MEDIA_BUCKET_ID: 'replit-objstore-current-bucket',
  };
  const res = validateObjectStorageQualification(valid);
  assert.equal(res.status, 'preflight-ready');
  assert.doesNotMatch(JSON.stringify(res), /replit-objstore/);
  assert.throws(() => validateObjectStorageQualification({ ...valid, CONFIRM_OBJECT_STORAGE_QUALIFICATION: 'false' }));
  assert.throws(() => validateObjectStorageQualification({ ...valid, PRODUCTION_LANDING_MEDIA_BUCKET_ID: '' }));
  assert.throws(() => validateObjectStorageQualification({ ...valid, PRODUCTION_LANDING_MEDIA_BUCKET_ID: 'bad bucket id' }));
  assert.throws(() =>
    validateObjectStorageQualification({
      ...valid,
      PRODUCTION_LANDING_MEDIA_BUCKET_ID: valid.LANDING_MEDIA_BUCKET_ID,
    })
  );
  assert.throws(() =>
    validateObjectStorageQualification({ ...valid, LANDING_MEDIA_STORAGE_MODE: 'isolated-local' })
  );
});

test('Object Storage media test requires explicit development opt-in and a separate bucket', () => {
  const valid = {
    APP_ENV: 'development',
    CONFIRM_OBJECT_STORAGE_QUALIFICATION: 'true',
    OBJECT_STORAGE_TEST_BUCKET_ID: 'replit-objstore-dedicated-test-bucket',
    LANDING_MEDIA_BUCKET_ID: 'replit-objstore-app-bucket',
    PRODUCTION_LANDING_MEDIA_BUCKET_ID: 'replit-objstore-production-bucket',
  };
  assert.deepEqual(validateObjectStorageTestQualification(valid), {
    provider: 'replit-object-storage',
    bucketConfigured: true,
    mode: 'dedicated-non-production-test',
    status: 'preflight-ready',
  });
  assert.doesNotMatch(JSON.stringify(validateObjectStorageTestQualification(valid)), /replit-objstore/);
  assert.throws(() => validateObjectStorageTestQualification({
    ...valid,
    CONFIRM_OBJECT_STORAGE_QUALIFICATION: 'false',
  }), /Explicit CONFIRM_OBJECT_STORAGE_QUALIFICATION/);
  assert.throws(() => validateObjectStorageTestQualification({
    ...valid,
    APP_ENV: 'production',
  }), /development-only/);
  assert.throws(() => validateObjectStorageTestQualification({
    ...valid,
    OBJECT_STORAGE_TEST_BUCKET_ID: '',
  }), /dedicated OBJECT_STORAGE_TEST_BUCKET_ID/);
  assert.throws(() => validateObjectStorageTestQualification({
    ...valid,
    OBJECT_STORAGE_TEST_BUCKET_ID: valid.LANDING_MEDIA_BUCKET_ID,
  }), /separate from app and production/);
  assert.throws(() => validateObjectStorageTestQualification({
    ...valid,
    OBJECT_STORAGE_TEST_BUCKET_ID: valid.PRODUCTION_LANDING_MEDIA_BUCKET_ID,
  }), /separate from app and production/);
  assert.throws(() => validateObjectStorageTestQualification({
    ...valid,
    LANDING_MEDIA_STORAGE_MODE: 'isolated-local',
  }), /Clear LANDING_MEDIA_STORAGE_MODE/);
});

test('default-bucket test requires a development-only, explicitly separated bucket with no app override', () => {
  const valid = {
    APP_ENV: 'development',
    CONFIRM_OBJECT_STORAGE_QUALIFICATION: 'true',
    OBJECT_STORAGE_TEST_BUCKET_ID: 'dedicated-test-bucket',
    PRODUCTION_LANDING_MEDIA_BUCKET_ID: 'separate-production-bucket',
  };
  assert.deepEqual(validateObjectStorageDefaultTestQualification(valid, 'dedicated-test-bucket'), {
    provider: 'replit-object-storage',
    bucketConfigured: true,
    mode: 'default-bucket-discovery-test',
    status: 'preflight-ready',
  });
  assert.doesNotMatch(
    JSON.stringify(validateObjectStorageDefaultTestQualification(valid, 'dedicated-test-bucket')),
    /dedicated-test-bucket|separate-production-bucket/,
  );
  assert.throws(() => validateObjectStorageDefaultTestQualification(
    {...valid, CONFIRM_OBJECT_STORAGE_QUALIFICATION: 'false'},
    'dedicated-test-bucket',
  ), /Explicit CONFIRM_OBJECT_STORAGE_QUALIFICATION/);
  assert.throws(() => validateObjectStorageDefaultTestQualification(
    {...valid, APP_ENV: 'production'},
    'dedicated-test-bucket',
  ), /development-only/);
  assert.throws(() => validateObjectStorageDefaultTestQualification(
    {...valid, NODE_ENV: 'production'},
    'dedicated-test-bucket',
  ), /not allowed in production/);
  assert.throws(() => validateObjectStorageDefaultTestQualification(
    {...valid, LANDING_MEDIA_BUCKET_ID: 'explicit-app-bucket'},
    'dedicated-test-bucket',
  ), /LANDING_MEDIA_BUCKET_ID must be unset/);
  assert.throws(() => validateObjectStorageDefaultTestQualification(
    {...valid, PRODUCTION_LANDING_MEDIA_BUCKET_ID: ''},
    'dedicated-test-bucket',
  ), /separate PRODUCTION_LANDING_MEDIA_BUCKET_ID is required/);
  assert.throws(() => validateObjectStorageDefaultTestQualification(
    {...valid, PRODUCTION_LANDING_MEDIA_BUCKET_ID: valid.OBJECT_STORAGE_TEST_BUCKET_ID},
    'dedicated-test-bucket',
  ), /separate from app and production/);
  assert.throws(() => validateObjectStorageDefaultTestQualification(
    valid,
    'different-default-bucket',
  ), /must match the dedicated Object Storage test bucket/);
  assert.throws(() => validateObjectStorageDefaultTestQualification(
    {...valid, LANDING_MEDIA_STORAGE_MODE: 'isolated-local'},
    'dedicated-test-bucket',
  ), /Clear LANDING_MEDIA_STORAGE_MODE/);
});

const text = { bsonType: 'string' };
const dateOrText = { bsonType: ['date', 'string'] };
const number = { bsonType: ['double', 'int', 'long', 'decimal'] };
const stringArray = { bsonType: 'array', items: text };

function validator(required = [], properties = {}) {
  return {
    $jsonSchema: {
      bsonType: 'object',
      required,
      additionalProperties: true,
      properties: {
        id: text,
        createdAt: dateOrText,
        updatedAt: dateOrText,
        provisioningId: text,
        fixtureHash: text,
        ...properties,
      },
    },
  };
}

const generic = validator();
const spec = (required = [], properties = {}, indexes = []) => ({
  validator: validator(required, properties),
  indexes,
});
const idx = (key, options = {}) => ({ key, options });
const idIndex = idx({ id: 1 }, {
  unique: true,
  partialFilterExpression: { id: { $type: 'string' } },
  name: 'uniq_string_id',
});

const appSpecs = {
  appointments: spec(['id'], { proId: text, clientId: text, slotId: text, status: text }, [
    idIndex,
    idx({ slotId: 1 }, { unique: true, partialFilterExpression: { slotId: { $type: 'string' } }, name: 'uniq_appointment_slot' }),
  ]),
  audit_logs: spec(['id'], { actorId: text, action: text }, [idIndex]),
  chat_messages: spec(['id'], { roomId: text, senderId: text, text }, [
    idIndex,
    idx({ roomId: 1, createdAt: 1 }),
  ]),
  chat_rooms: spec(['id'], { participants: stringArray }, [
    idIndex,
    idx({ participants: 1, lastMessageAt: -1 }),
  ]),
  client_profiles: spec(['id', 'userId'], { userId: text, email: text }, [
    idIndex,
    idx({ userId: 1 }, { unique: true, name: 'uniq_client_user' }),
  ]),
  cms_pages: spec(['id'], { slug: text, title: text }, [
    idIndex,
    idx({ slug: 1 }, { unique: true, partialFilterExpression: { slug: { $type: 'string' } }, name: 'uniq_cms_slug' }),
  ]),
  coupons: spec(['id', 'code'], { code: text, percentOff: number, amountOff: number }, [
    idIndex,
    idx({ code: 1 }, { unique: true, name: 'uniq_coupon_code' }),
  ]),
  credits_transactions: spec(['id', 'proId', 'type', 'amount'], { proId: text, type: text, amount: number, stripeSessionId: text }, [
    idIndex,
    idx({ stripeSessionId: 1 }, {
      unique: true,
      partialFilterExpression: { stripeSessionId: { $type: 'string' } },
      name: 'uniq_stripeSessionId',
    }),
    idx({ proId: 1, createdAt: -1 }),
  ]),
  disputes: spec(['id'], { clientId: text, proId: text, status: text }, [idIndex]),
  email_logs: spec(['id'], { to: text, subject: text, status: text }, [idIndex]),
  estimate_templates: spec(['id'], { proId: text, title: text }, [idIndex]),
  forum_comments: spec(['id'], { postId: text, authorId: text, text }, [idIndex]),
  forum_posts: spec(['id'], { authorId: text, title: text, body: text }, [
    idIndex,
    idx({ industry: 1, isPinned: -1, createdAt: -1 }),
  ]),
  guarantee_flags: spec(['id', 'targetId', 'targetType'], { targetId: text, targetType: text }, [
    idIndex,
    idx({ targetId: 1, targetType: 1 }, { unique: true, name: 'uniq_guarantee_target' }),
  ]),
  industries: spec(['id', 'slug', 'name'], { slug: text, name: text, displayOrder: number }, [
    idIndex,
    idx({ slug: 1 }, { unique: true, name: 'uniq_industry_slug' }),
    idx({ displayOrder: 1 }),
    idx({ name: 1 }),
  ]),
  invoices: spec(['id'], { proId: text, status: text, total: number, lineItems: { bsonType: 'array' } }, [
    idIndex,
    idx({ proId: 1, createdAt: -1 }),
  ]),
  jobs: spec(['id'], { serviceSlug: text, status: text }, [
    idIndex,
    idx({ location: '2dsphere' }),
  ]),
  landing_page_media: spec(['id'], { isActive: { bsonType: 'bool' }, displayOrder: number }, [
    idIndex,
    idx({ isActive: 1, displayOrder: 1 }),
  ]),
  landing_page_media_settings: spec(['id'], { id: text }, [
    idx({ id: 1 }, { unique: true, name: 'uniq_landing_media_settings_id' }),
  ]),
  lead_engagement_logs: spec(['id', 'leadId'], { leadId: text, proId: text, event: text, timestamp: dateOrText }, [
    idIndex,
    idx({ leadId: 1, proId: 1, timestamp: 1 }),
  ]),
  lead_scores: spec(['id', 'leadId'], { leadId: text, leadType: text, maxBuyers: number }, [
    idIndex,
    idx({ leadId: 1 }, { unique: true, name: 'uniq_lead_score_lead' }),
  ]),
  lead_verifications: spec(['id', 'leadId'], { leadId: text, type: text, verified: { bsonType: 'bool' } }, [
    idIndex,
    idx({ leadId: 1, type: 1 }),
  ]),
  leads: spec(['id', 'status'], {
    status: text,
    serviceId: text,
    serviceSlug: { bsonType: ['string', 'null'] },
    revealedBy: stringArray,
    creditCost: number,
  }, [
    idIndex,
    idx({ status: 1, createdAt: -1 }),
    idx({ serviceSlug: 1, status: 1 }),
    idx({ location: '2dsphere' }),
  ]),
  login_attempts: spec(['identifier'], { identifier: text, failedCount: number }, [
    idx({ identifier: 1 }, { unique: true, name: 'uniq_login_attempt_identifier' }),
  ]),
  notifications: spec(['id', 'userId'], { userId: text, type: text, read: { bsonType: 'bool' } }, [
    idIndex,
    idx({ userId: 1, read: 1, createdAt: -1 }),
    idx({ dedupeKey: 1 }, { unique: true, sparse: true, name: 'uniq_notification_dedupe' }),
  ]),
  password_reset_tokens: spec(['tokenHash', 'expiresAt'], { tokenHash: text, expiresAt: dateOrText }, [
    idx({ tokenHash: 1 }, { unique: true, name: 'uniq_password_reset_hash' }),
    idx({ expiresAt: 1 }, { expireAfterSeconds: 0, name: 'ttl_password_reset_expiry' }),
  ]),
  payment_transactions: spec(['id', 'sessionId', 'proId', 'amount', 'status', 'paymentStatus'], {
    sessionId: text,
    proId: text,
    amount: number,
    credits: number,
    status: text,
    paymentStatus: text,
  }, [
    idIndex,
    idx({ sessionId: 1 }, { unique: true, name: 'uniq_payment_session' }),
  ]),
  policy_versions: spec(['id'], { version: text, effectiveAt: dateOrText }, [idIndex]),
  pricing_overrides: spec(['id', 'creditCost', 'active'], { serviceSlug: { bsonType: ['string', 'null'] }, zip: { bsonType: ['string', 'null'] }, creditCost: number, active: { bsonType: 'bool' } }, [
    idIndex,
    idx({ serviceSlug: 1, zip: 1 }, { unique: true, partialFilterExpression: { active: true }, name: 'uniq_active_pricing_override' }),
  ]),
  pro_doc_templates: spec(['id'], { proId: text, title: text }, [idIndex]),
  pro_notes: spec(['id', 'proId'], { proId: text, title: text }, [
    idIndex,
    idx({ proId: 1, updatedAt: -1 }),
  ]),
  pro_profiles: spec(['id', 'userId'], {
    userId: text,
    credits: number,
    services: stringArray,
    serviceIds: stringArray,
    skillIds: stringArray,
  }, [
    idIndex,
    idx({ userId: 1 }, { unique: true, name: 'uniq_pro_user' }),
    idx({ referralCode: 1 }, { unique: true, sparse: true, name: 'uniq_pro_referral_code' }),
    idx({ industryId: 1 }),
    idx({ location: '2dsphere' }),
  ]),
  pro_projects: spec(['id', 'proId'], { proId: text, title: text }, [
    idIndex,
    idx({ proId: 1, createdAt: -1 }),
  ]),
  pro_skills: spec(['id', 'proId', 'skillId'], { proId: text, skillId: text }, [
    idIndex,
    idx({ proId: 1 }),
    idx({ skillId: 1 }),
    idx({ proId: 1, skillId: 1 }, { unique: true, name: 'uniq_pro_skill_pair' }),
  ]),
  push_logs: spec(['id', 'userId'], { userId: text, provider: text }, [idIndex]),
  push_subscriptions: spec(['id', 'userId', 'endpoint'], { userId: text, endpoint: text }, [
    idIndex,
    idx({ userId: 1, endpoint: 1 }, { unique: true, name: 'uniq_user_push_endpoint' }),
  ]),
  queue_jobs: spec(['id'], { type: text, status: text }, [idIndex]),
  quotes: spec(['id'], { proId: text, status: text, total: number, lineItems: { bsonType: 'array' } }, [
    idIndex,
    idx({ proId: 1, createdAt: -1 }),
  ]),
  recurring_invoices: spec(['id', 'proId'], { proId: text, status: text }, [idIndex]),
  refund_decisions: spec(['id', 'leadId', 'proId', 'status'], { leadId: text, proId: text, status: text, refundCredits: number }, [idIndex]),
  reviews: spec(['id', 'proId', 'rating'], { proId: text, rating: number }, [idIndex]),
  schedule_slots: spec(['id', 'proId', 'date', 'startTime'], { proId: text, date: text, startTime: text }, [
    idIndex,
    idx({ proId: 1, date: 1, startTime: 1 }, { unique: true, name: 'uniq_pro_slot_start' }),
  ]),
  services: spec(['id', 'slug', 'name'], { slug: text, name: text, industryId: text, industrySlug: text, creditCost: number }, [
    idIndex,
    idx({ slug: 1 }, { unique: true, name: 'uniq_service_slug' }),
    idx({ industrySlug: 1 }),
    idx({ industryId: 1 }),
    idx({ industryId: 1, name: 1 }, { unique: true, collation: { locale: 'en', strength: 2 }, name: 'uniq_service_name_per_industry_ci' }),
    idx({ displayOrder: 1 }),
    idx({ name: 1 }),
  ]),
  settings: spec(['id'], { siteName: text, leadCost: number, creditsPerMonth: number }, [
    idx({ id: 1 }, { unique: true, name: 'uniq_settings_id' }),
  ]),
  skills: spec(['id', 'slug', 'name'], { slug: text, name: text, serviceId: text, serviceSlug: text, industryId: text, industrySlug: text }, [
    idIndex,
    idx({ slug: 1 }, { unique: true, name: 'uniq_skill_slug' }),
    idx({ serviceId: 1 }),
    idx({ serviceSlug: 1 }),
    idx({ industryId: 1 }),
    idx({ industrySlug: 1 }),
    idx({ serviceId: 1, name: 1 }, { unique: true, collation: { locale: 'en', strength: 2 }, name: 'uniq_skill_name_per_service_ci' }),
    idx({ searchableName: 1 }),
    idx({ displayOrder: 1 }),
  ]),
  sms_logs: spec(['id'], { to: text, status: text, provider: text }, [idIndex]),
  users: spec(['id', 'email', 'role'], { email: text, role: text, name: text, password: text }, [
    idIndex,
    idx({ email: 1 }, { unique: true, name: 'uniq_user_email' }),
  ]),
};

const sharedIndexes = {
  credits_transactions: [idx({ proId: 1, createdAt: -1 })],
};

export const STAGING_COLLECTION_SPECS = Object.freeze(
  Object.fromEntries(
    Object.entries(appSpecs).map(([name, value]) => [
      name,
      Object.freeze({
        validator: value.validator || generic,
        indexes: Object.freeze([
          ...(value.indexes || []),
          ...(sharedIndexes[name] || []),
        ]),
      }),
    ]),
  ),
);

export const STAGING_COLLECTION_NAMES = Object.freeze(Object.keys(STAGING_COLLECTION_SPECS).sort());

// Historical/isolated-only collections are inventoried but never mutated by the managed provisioner.
export const PRESERVED_NON_PROVISIONED_COLLECTIONS = Object.freeze([
  'categories',
  'demo_initialization',
  'migrations',
]);

export const STAGING_READINESS_CLAIM_ID = 'synthetic-readiness-v2';
export const STAGING_PROVISIONING_ID = 'pl-staging-acceptance-v1';

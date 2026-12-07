const text = { bsonType: ['string', 'null'] };
const dateOrText = { bsonType: ['date', 'string'] };
const number = { bsonType: ['double', 'int', 'long', 'decimal'] };
const stringArray = { bsonType: 'array', items: text };

function validator(properties = {}) {
  return {
    $jsonSchema: {
      bsonType: 'object',
      // Application collections have several legacy/API write shapes. Keep fields
      // optional and validate stable types only; fixture-level required fields and
      // relationships are checked separately before a readiness claim is completed.
      // MongoDB rejects an empty `required` array, so the keyword is omitted.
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
const spec = (_fixtureRequired = [], properties = {}, indexes = []) => ({
  validator: validator(properties),
  indexes: indexes.filter(Boolean),
});
const idx = (key, options = {}) => ({ key, options });
const idIndex = null;

const appSpecs = {
  // Empty on provisioning; only an approved provider reservation can populate daily rows.
  google_places_usage: {
    validator: {$jsonSchema: {
      bsonType:'object',
      required:['_id','day','attempts','reservedMicroUsd','createdAt'],
      additionalProperties:false,
      properties:{
        _id:{bsonType:'string',pattern:'^global:[0-9]{4}-[0-9]{2}-[0-9]{2}
  // Preserve daily quota and billing evidence for owner-reviewed disposition.
  ai_classification_usage: spec([], {
    _id:{bsonType:'string'},day:{bsonType:'string',pattern:'^[0-9]{4}-[0-9]{2}-[0-9]{2}$'},
    scope:{enum:['account','global']},attempts:{bsonType:['int','long'],minimum:0},
    minutes:{bsonType:'object',additionalProperties:{bsonType:['int','long'],minimum:0}},
    responses:{bsonType:['int','long'],minimum:0},prompt_tokens:{bsonType:['int','long'],minimum:0},
    completion_tokens:{bsonType:['int','long'],minimum:0},total_tokens:{bsonType:['int','long'],minimum:0},
    unknown_usage_responses:{bsonType:['int','long'],minimum:0},reserved_cost_microusd:{bsonType:['int','long'],minimum:0},
  },[idx({scope:1,day:1},{name:'ai_usage_scope_day_review'})]),
  appointments: spec(['id'], { proId: text, clientId: text, slotId: text, status: text,lifecycleEmailIntent:{bsonType:'object'},lifecycleEmailPending:{bsonType:'bool'} }, [
    idIndex,
    idx({lifecycleEmailPending:1,'lifecycleEmailIntent.version':1,lifecycleEmailNextAt:1,'lifecycleEmailIntent.at':1},{name:'appointment_lifecycle_email_recovery'}),
  ]),
  audit_logs: spec(['id'], { actorId: text, action: text }, [idIndex]),
  chat_messages: spec(['id'], { roomId: text, senderId: text, text ,communicationEmailIntent:{bsonType:'object'},communicationEmailRecordedAt:dateOrText,communicationEmailNextAt:dateOrText}, [
    idx({'communicationEmailIntent.version':1,communicationEmailRecordedAt:1,communicationEmailNextAt:1,'communicationEmailIntent.at':1},{name:'chat_email_recovery'}),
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
  disputes: spec(['id'], { clientId: text, proId: text, status: text,disputeEmailVersion:number,disputeEmailEvents:{bsonType:'array'} }, [
    idIndex,idx({disputeEmailVersion:1,'disputeEmailEvents.recordedAt':1,createdAt:1},{name:'dispute_email_recovery'}),
  ]),
  email_logs: spec(['id'], { to: text, subject: text, status: text }, [idIndex]),
  // Deterministic _id is the cross-language receipt event identity. No TTL:
  // retained accepted/uncertain records prevent accidental historical replay.
  email_outbox: spec([], { name:text,eventId:text,userId:text,status:text,attempts:number,
    receiptVersion:number,jobEventVersion:number,disputeEventVersion:number,leadEventVersion:number,photoEventVersion:number,quoteEventVersion:number,lifecycleEventVersion:number,communicationEventVersion:number,accountEventVersion:number,liveMode:{bsonType:'bool'},nextAt:dateOrText,leaseUntil:dateOrText }, [
    idx({name:1,receiptVersion:1,status:1,attempts:1,nextAt:1,createdAt:1},{name:'receipt_outbox_pending'}),
    idx({name:1,receiptVersion:1,status:1,leaseUntil:1},{name:'receipt_outbox_expired_lease'}),
    idx({name:1,jobEventVersion:1,status:1,attempts:1,nextAt:1,createdAt:1},{name:'job_outbox_pending'}),
    idx({name:1,jobEventVersion:1,status:1,leaseUntil:1},{name:'job_outbox_expired_lease'}),
    idx({name:1,disputeEventVersion:1,status:1,attempts:1,nextAt:1,createdAt:1},{name:'dispute_outbox_pending'}),
    idx({name:1,disputeEventVersion:1,status:1,leaseUntil:1},{name:'dispute_outbox_expired_lease'}),
    idx({name:1,leadEventVersion:1,status:1,attempts:1,nextAt:1,createdAt:1},{name:'lead_outbox_pending'}),
    idx({name:1,leadEventVersion:1,status:1,leaseUntil:1},{name:'lead_outbox_expired_lease'}),
    idx({name:1,photoEventVersion:1,status:1,attempts:1,nextAt:1,createdAt:1},{name:'photo_outbox_pending'}),
    idx({name:1,photoEventVersion:1,status:1,leaseUntil:1},{name:'photo_outbox_expired_lease'}),
    idx({name:1,quoteEventVersion:1,status:1,attempts:1,nextAt:1,createdAt:1},{name:'quote_outbox_pending'}),
    idx({name:1,quoteEventVersion:1,status:1,leaseUntil:1},{name:'quote_outbox_expired_lease'}),
    idx({name:1,lifecycleEventVersion:1,status:1,attempts:1,nextAt:1,createdAt:1},{name:'lifecycle_outbox_pending'}),
    idx({name:1,lifecycleEventVersion:1,status:1,leaseUntil:1},{name:'lifecycle_outbox_expired_lease'}),
    idx({name:1,communicationEventVersion:1,status:1,attempts:1,nextAt:1,createdAt:1},{name:'communication_outbox_pending'}),
    idx({name:1,communicationEventVersion:1,status:1,leaseUntil:1},{name:'communication_outbox_expired_lease'}),
    idx({name:1,accountEventVersion:1,status:1,attempts:1,nextAt:1,createdAt:1},{name:'account_outbox_pending'}),
    idx({name:1,accountEventVersion:1,status:1,leaseUntil:1},{name:'account_outbox_expired_lease'}),
  ]),
  account_verifications: spec([], {state:text,expiresAt:dateOrText,attempts:number}, []),
  // Calendar lock ownership is retained on ambiguous interruption. Never expire it automatically.
  calendar_write_locks: spec([], {owner:text,createdAt:dateOrText}, []),
  admin_credit_adjustments: spec([], {proId:text,userId:text,state:text,amount:number,nextAttemptAt:dateOrText}, [
    idx({state:1,nextAttemptAt:1,createdAt:1},{name:'admin_adjustment_recovery'}),
  ]),
  document_deliveries: spec([], {kind:text,logicalId:text,proId:text,actorId:text,state:text}, [
    idx({proId:1,state:1,createdAt:1},{name:'document_delivery_review'}),
  ]),
  financial_review_runs: spec([], {actorId:text,version:number}, [
    idx({createdAt:-1},{name:'financial_review_recent'}),
  ]),
  lead_purchase_claims: spec([], {leadId:text,proId:text,userId:text,state:text,cost:number,bonus:number,mode:text,nextAttemptAt:dateOrText,guaranteeDueAt:dateOrText,communicationEmailIntent:{bsonType:'object'},communicationEmailRecordedAt:dateOrText,communicationEmailNextAt:dateOrText}, [
    idx({'communicationEmailIntent.version':1,communicationEmailRecordedAt:1,communicationEmailNextAt:1,'communicationEmailIntent.at':1},{name:'match_email_recovery'}),
    idx({state:1,nextAttemptAt:1,createdAt:1},{name:'lead_claim_recovery'}),
    idx({state:1,guaranteeDueAt:1},{name:'lead_claim_guarantee_due'}),
  ]),
  payment_reversal_events: spec([], {eventId:text,sessionId:text,proId:text,state:text,liveMode:{bsonType:'bool'},amountCents:number}, [
    idx({liveMode:1,eventId:1},{unique:true,partialFilterExpression:{liveMode:{$type:'bool'},eventId:{$type:'string'}},name:'uniq_reversal_mode_event'}),
    idx({state:1,settlementNextAt:1,createdAt:1},{name:'reversal_recovery'}),
  ]),
  referral_redemptions: spec([], {profileId:text,userId:text,referrerId:text,state:text,nextAttemptAt:dateOrText}, [
    idx({state:1,nextAttemptAt:1,createdAt:1},{name:'referral_recovery'}),
  ]),
  refund_claims: spec([], {leadId:text,proId:text,userId:text,state:text,amount:number,nextAttemptAt:dateOrText}, [
    idx({state:1,nextAttemptAt:1,createdAt:1},{name:'refund_claim_recovery'}),
  ]),
  estimate_templates: spec(['id'], { proId: text, title: text }, [idIndex]),
  forum_comments: spec(['id'], { postId: text, authorId: text, text }, [idIndex,idx({postId:1,postDocumentId:1,createdAt:1},{name:'forum_comment_identity'})]),
  forum_posts: spec(['id'], { authorId: text, title: text, body: text }, [
    idIndex,
    idx({ industry: 1, isPinned: -1, createdAt: -1 }),
    idx({'forumAuditPending.0':1},{name:'forum_audit_recovery'}),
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
  jobs: spec(['id'], { serviceSlug: text, status: text,jobPostedIntentVersion:number,jobPostedOutboxRecordedAt:dateOrText,jobPostedOutboxNextAt:dateOrText,lifecycleEmailIntent:{bsonType:'object'},lifecycleEmailPending:{bsonType:'bool'} }, [
    idIndex,
    idx({lifecycleEmailPending:1,'lifecycleEmailIntent.version':1,lifecycleEmailNextAt:1,'lifecycleEmailIntent.at':1},{name:'job_lifecycle_email_recovery'}),
    idx({jobPostedIntentVersion:1,jobPostedOutboxRecordedAt:1,jobPostedOutboxNextAt:1,createdAt:1},{name:'job_email_recovery'}),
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
    tradeId:text,requiredSkillIds:stringArray,leadEmailIntentVersion:number,leadEmailRecipients:{bsonType:'array'},leadEmailRecordedAt:dateOrText,leadEmailNextAt:dateOrText,guestVerification:{bsonType:'object'},publicationEvidence:{bsonType:'object'},photoEmailEvents:{bsonType:'array'},photoEmailPending:{bsonType:'bool'},photoEmailRevision:number,photoEmailNextAt:dateOrText,
    serviceSlug: { bsonType: ['string', 'null'] },
    revealedBy: stringArray,
    creditCost: number,
  }, [
    idIndex,
    idx({ status: 1, createdAt: -1 }),
    idx({ serviceSlug: 1, status: 1 }),
    idx({leadEmailIntentVersion:1,leadEmailRecordedAt:1,leadEmailNextAt:1,leadPublishedAt:1},{name:'lead_email_recovery'}),
    idx({photoEmailPending:1,photoEmailNextAt:1,createdAt:1},{name:'photo_email_recovery'}),
    idx({ location: '2dsphere' }),
  ]),
  login_attempts: spec(['identifier'], { identifier: text, failedCount: number }, [
    idx({ identifier: 1 }, { unique: true, name: 'uniq_login_attempt_identifier' }),
    idx({lockoutEmailPending:1,lockoutEmailNextAt:1},{name:'login_lockout_email_recovery'}),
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
    fulfillmentVersion:number,fulfillmentState:text,receiptIntentVersion:number,receiptOutboxId:text,receiptOutboxRecordedAt:dateOrText,
  }, [
    idIndex,
    // Pre-provider checkout intents have no sessionId yet. Multiple pending
    // intents must coexist; real session identity is still unique.
    idx({ sessionId: 1 }, { unique: true, partialFilterExpression:{sessionId:{$type:'string'}}, name: 'uniq_payment_session' }),
    idx({receiptIntentVersion:1,fulfillmentState:1,receiptOutboxRecordedAt:1,receiptOutboxNextAt:1,verifiedAt:1},{name:'payment_receipt_recovery'}),
  ]),
  policy_versions: spec(['id'], { version: text, effectiveAt: dateOrText }, [idIndex]),
  pricing_overrides: spec(['id', 'creditCost', 'active'], { tradeId:{bsonType:['string','null']},skillId:{bsonType:['string','null']},serviceSlug: { bsonType: ['string', 'null'] }, zip: { bsonType: ['string', 'null'] }, creditCost: number, active: { bsonType: 'bool' } }, [
    idIndex,
    idx({ serviceSlug: 1, skillId:1, zip: 1 }, { unique: true, partialFilterExpression: { active: true }, name: 'uniq_active_trade_skill_pricing_override' }),
  ]),
  pro_doc_templates: spec(['id'], { proId: text, title: text }, [idIndex]),
  pro_notes: spec(['id', 'proId'], { proId: text, title: text }, [
    idIndex,
    idx({ proId: 1, updatedAt: -1 }),
  ]),
  pro_profiles: spec(['id', 'userId'], {
    userId: text,
    credits: number,
    lowCreditEmailState:{bsonType:'object'},
    services: stringArray,
    serviceIds: stringArray,
    skillIds: stringArray,
    qualifications:{bsonType:'array'},taxonomyVersion:number,
  }, [
    idIndex,
    idx({ userId: 1 }, { unique: true, name: 'uniq_pro_user' }),
    idx({ referralCode: 1 }, { unique: true, sparse: true, name: 'uniq_pro_referral_code' }),
    idx({ industryId: 1 }),
    idx({credits:1,'lowCreditEmailState.low':1,'lowCreditEmailState.threshold':1},{name:'low_credit_observation'}),
    idx({'lowCreditEmailState.pending':1,'lowCreditEmailState.nextAt':1},{name:'low_credit_email_recovery'}),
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
  quotes: spec(['id'], { proId: text, status: text, total: number, lineItems: { bsonType: 'array' },quoteEmailIntent:{bsonType:'object'},quoteEmailRecordedAt:dateOrText,quoteEmailNextAt:dateOrText ,communicationEmailIntent:{bsonType:'object'},communicationEmailRecordedAt:dateOrText,communicationEmailNextAt:dateOrText}, [
    idx({'communicationEmailIntent.version':1,communicationEmailRecordedAt:1,communicationEmailNextAt:1,'communicationEmailIntent.at':1},{name:'quote_received_email_recovery'}),
    idIndex,
    idx({'quoteEmailIntent.version':1,quoteEmailRecordedAt:1,quoteEmailNextAt:1,createdAt:1},{name:'quote_email_recovery'}),
    idx({ proId: 1, createdAt: -1 }),
  ]),
  recurring_invoices: spec(['id', 'proId'], { proId: text, status: text }, [idIndex]),
  refund_decisions: spec(['id', 'leadId', 'proId', 'status'], { leadId: text, proId: text, status: text, refundCredits: number }, [idIndex]),
  reviews: spec(['id', 'proId', 'rating'], { proId: text, rating: number }, [idIndex]),
  schedule_slots: spec(['id', 'proId', 'date', 'startTime'], { proId: text, date: dateOrText, startTime: text }, [
    idIndex,
    idx({ proId: 1, date: 1, startTime: 1 }),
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
  users: spec(['id', 'email', 'role'], { email: text, role: text, name: text, password: text,welcomeEmailIntent:{bsonType:'object'},welcomeEmailPending:{bsonType:'bool'},securityEmailIntent:{bsonType:'object'},securityEmailPending:{bsonType:'bool'} }, [
    idx({welcomeEmailPending:1,verifiedEmail:1,welcomeEmailNextAt:1,createdAt:1},{name:'welcome_email_recovery'}),
    idx({approvalEmailPending:1,verifiedEmail:1,approvalEmailNextAt:1,createdAt:1},{name:'approval_email_recovery'}),
    idx({securityEmailPending:1,securityEmailNextAt:1,passwordChangedAt:1},{name:'security_email_recovery'}),
    idIndex,
    idx({ email: 1 }, { unique: true, name: 'uniq_user_email' }),
  ]),
};

export const STAGING_COLLECTION_SPECS = Object.freeze(
  Object.fromEntries(
    Object.entries(appSpecs).map(([name, value]) => [
      name,
      Object.freeze({
        validator: value.validator || generic,
        indexes: Object.freeze(value.indexes || []),
      }),
    ]),
  ),
);

export const STAGING_COLLECTION_NAMES = Object.freeze(Object.keys(STAGING_COLLECTION_SPECS).sort());

// These references are intentionally not provisioned: categories is a legacy
// migration-only alias, demo_initialization is for disposable demo seeding, and
// migrations is a read-only historical ledger because the migration runner is disabled.
export const STAGING_COLLECTION_EXCLUSIONS = Object.freeze({
  categories: 'legacy taxonomy alias; referenced only by disabled historical migrations',
  demo_initialization: 'disposable demo-seed claim; managed staging never runs demo seeding',
  migrations: 'historical migration ledger; runner is disabled and must not be replayed',
});
export const PRESERVED_NON_PROVISIONED_COLLECTIONS = Object.freeze(Object.keys(STAGING_COLLECTION_EXCLUSIONS));
export const STAGING_METADATA_COLLECTIONS = Object.freeze([
  'infrastructure_checks',
]);

export const STAGING_READINESS_CLAIM_ID = 'synthetic-readiness-v2';
export const STAGING_READINESS_VERSION = 2;
export const STAGING_PROVISIONING_ID = 'pl-staging-acceptance-v1';
},
        day:{bsonType:'string',pattern:'^[0-9]{4}-[0-9]{2}-[0-9]{2}
  // Preserve daily quota and billing evidence for owner-reviewed disposition.
  ai_classification_usage: spec([], {
    _id:{bsonType:'string'},day:{bsonType:'string',pattern:'^[0-9]{4}-[0-9]{2}-[0-9]{2}$'},
    scope:{enum:['account','global']},attempts:{bsonType:['int','long'],minimum:0},
    minutes:{bsonType:'object',additionalProperties:{bsonType:['int','long'],minimum:0}},
    responses:{bsonType:['int','long'],minimum:0},prompt_tokens:{bsonType:['int','long'],minimum:0},
    completion_tokens:{bsonType:['int','long'],minimum:0},total_tokens:{bsonType:['int','long'],minimum:0},
    unknown_usage_responses:{bsonType:['int','long'],minimum:0},
  },[idx({scope:1,day:1},{name:'ai_usage_scope_day_review'})]),
  appointments: spec(['id'], { proId: text, clientId: text, slotId: text, status: text,lifecycleEmailIntent:{bsonType:'object'},lifecycleEmailPending:{bsonType:'bool'} }, [
    idIndex,
    idx({lifecycleEmailPending:1,'lifecycleEmailIntent.version':1,lifecycleEmailNextAt:1,'lifecycleEmailIntent.at':1},{name:'appointment_lifecycle_email_recovery'}),
  ]),
  audit_logs: spec(['id'], { actorId: text, action: text }, [idIndex]),
  chat_messages: spec(['id'], { roomId: text, senderId: text, text ,communicationEmailIntent:{bsonType:'object'},communicationEmailRecordedAt:dateOrText,communicationEmailNextAt:dateOrText}, [
    idx({'communicationEmailIntent.version':1,communicationEmailRecordedAt:1,communicationEmailNextAt:1,'communicationEmailIntent.at':1},{name:'chat_email_recovery'}),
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
  disputes: spec(['id'], { clientId: text, proId: text, status: text,disputeEmailVersion:number,disputeEmailEvents:{bsonType:'array'} }, [
    idIndex,idx({disputeEmailVersion:1,'disputeEmailEvents.recordedAt':1,createdAt:1},{name:'dispute_email_recovery'}),
  ]),
  email_logs: spec(['id'], { to: text, subject: text, status: text }, [idIndex]),
  // Deterministic _id is the cross-language receipt event identity. No TTL:
  // retained accepted/uncertain records prevent accidental historical replay.
  email_outbox: spec([], { name:text,eventId:text,userId:text,status:text,attempts:number,
    receiptVersion:number,jobEventVersion:number,disputeEventVersion:number,leadEventVersion:number,photoEventVersion:number,quoteEventVersion:number,lifecycleEventVersion:number,communicationEventVersion:number,accountEventVersion:number,liveMode:{bsonType:'bool'},nextAt:dateOrText,leaseUntil:dateOrText }, [
    idx({name:1,receiptVersion:1,status:1,attempts:1,nextAt:1,createdAt:1},{name:'receipt_outbox_pending'}),
    idx({name:1,receiptVersion:1,status:1,leaseUntil:1},{name:'receipt_outbox_expired_lease'}),
    idx({name:1,jobEventVersion:1,status:1,attempts:1,nextAt:1,createdAt:1},{name:'job_outbox_pending'}),
    idx({name:1,jobEventVersion:1,status:1,leaseUntil:1},{name:'job_outbox_expired_lease'}),
    idx({name:1,disputeEventVersion:1,status:1,attempts:1,nextAt:1,createdAt:1},{name:'dispute_outbox_pending'}),
    idx({name:1,disputeEventVersion:1,status:1,leaseUntil:1},{name:'dispute_outbox_expired_lease'}),
    idx({name:1,leadEventVersion:1,status:1,attempts:1,nextAt:1,createdAt:1},{name:'lead_outbox_pending'}),
    idx({name:1,leadEventVersion:1,status:1,leaseUntil:1},{name:'lead_outbox_expired_lease'}),
    idx({name:1,photoEventVersion:1,status:1,attempts:1,nextAt:1,createdAt:1},{name:'photo_outbox_pending'}),
    idx({name:1,photoEventVersion:1,status:1,leaseUntil:1},{name:'photo_outbox_expired_lease'}),
    idx({name:1,quoteEventVersion:1,status:1,attempts:1,nextAt:1,createdAt:1},{name:'quote_outbox_pending'}),
    idx({name:1,quoteEventVersion:1,status:1,leaseUntil:1},{name:'quote_outbox_expired_lease'}),
    idx({name:1,lifecycleEventVersion:1,status:1,attempts:1,nextAt:1,createdAt:1},{name:'lifecycle_outbox_pending'}),
    idx({name:1,lifecycleEventVersion:1,status:1,leaseUntil:1},{name:'lifecycle_outbox_expired_lease'}),
    idx({name:1,communicationEventVersion:1,status:1,attempts:1,nextAt:1,createdAt:1},{name:'communication_outbox_pending'}),
    idx({name:1,communicationEventVersion:1,status:1,leaseUntil:1},{name:'communication_outbox_expired_lease'}),
    idx({name:1,accountEventVersion:1,status:1,attempts:1,nextAt:1,createdAt:1},{name:'account_outbox_pending'}),
    idx({name:1,accountEventVersion:1,status:1,leaseUntil:1},{name:'account_outbox_expired_lease'}),
  ]),
  account_verifications: spec([], {state:text,expiresAt:dateOrText,attempts:number}, []),
  // Calendar lock ownership is retained on ambiguous interruption. Never expire it automatically.
  calendar_write_locks: spec([], {owner:text,createdAt:dateOrText}, []),
  admin_credit_adjustments: spec([], {proId:text,userId:text,state:text,amount:number,nextAttemptAt:dateOrText}, [
    idx({state:1,nextAttemptAt:1,createdAt:1},{name:'admin_adjustment_recovery'}),
  ]),
  document_deliveries: spec([], {kind:text,logicalId:text,proId:text,actorId:text,state:text}, [
    idx({proId:1,state:1,createdAt:1},{name:'document_delivery_review'}),
  ]),
  financial_review_runs: spec([], {actorId:text,version:number}, [
    idx({createdAt:-1},{name:'financial_review_recent'}),
  ]),
  lead_purchase_claims: spec([], {leadId:text,proId:text,userId:text,state:text,cost:number,bonus:number,mode:text,nextAttemptAt:dateOrText,guaranteeDueAt:dateOrText,communicationEmailIntent:{bsonType:'object'},communicationEmailRecordedAt:dateOrText,communicationEmailNextAt:dateOrText}, [
    idx({'communicationEmailIntent.version':1,communicationEmailRecordedAt:1,communicationEmailNextAt:1,'communicationEmailIntent.at':1},{name:'match_email_recovery'}),
    idx({state:1,nextAttemptAt:1,createdAt:1},{name:'lead_claim_recovery'}),
    idx({state:1,guaranteeDueAt:1},{name:'lead_claim_guarantee_due'}),
  ]),
  payment_reversal_events: spec([], {eventId:text,sessionId:text,proId:text,state:text,liveMode:{bsonType:'bool'},amountCents:number}, [
    idx({liveMode:1,eventId:1},{unique:true,partialFilterExpression:{liveMode:{$type:'bool'},eventId:{$type:'string'}},name:'uniq_reversal_mode_event'}),
    idx({state:1,settlementNextAt:1,createdAt:1},{name:'reversal_recovery'}),
  ]),
  referral_redemptions: spec([], {profileId:text,userId:text,referrerId:text,state:text,nextAttemptAt:dateOrText}, [
    idx({state:1,nextAttemptAt:1,createdAt:1},{name:'referral_recovery'}),
  ]),
  refund_claims: spec([], {leadId:text,proId:text,userId:text,state:text,amount:number,nextAttemptAt:dateOrText}, [
    idx({state:1,nextAttemptAt:1,createdAt:1},{name:'refund_claim_recovery'}),
  ]),
  estimate_templates: spec(['id'], { proId: text, title: text }, [idIndex]),
  forum_comments: spec(['id'], { postId: text, authorId: text, text }, [idIndex,idx({postId:1,postDocumentId:1,createdAt:1},{name:'forum_comment_identity'})]),
  forum_posts: spec(['id'], { authorId: text, title: text, body: text }, [
    idIndex,
    idx({ industry: 1, isPinned: -1, createdAt: -1 }),
    idx({'forumAuditPending.0':1},{name:'forum_audit_recovery'}),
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
  jobs: spec(['id'], { serviceSlug: text, status: text,jobPostedIntentVersion:number,jobPostedOutboxRecordedAt:dateOrText,jobPostedOutboxNextAt:dateOrText,lifecycleEmailIntent:{bsonType:'object'},lifecycleEmailPending:{bsonType:'bool'} }, [
    idIndex,
    idx({lifecycleEmailPending:1,'lifecycleEmailIntent.version':1,lifecycleEmailNextAt:1,'lifecycleEmailIntent.at':1},{name:'job_lifecycle_email_recovery'}),
    idx({jobPostedIntentVersion:1,jobPostedOutboxRecordedAt:1,jobPostedOutboxNextAt:1,createdAt:1},{name:'job_email_recovery'}),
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
    tradeId:text,requiredSkillIds:stringArray,leadEmailIntentVersion:number,leadEmailRecipients:{bsonType:'array'},leadEmailRecordedAt:dateOrText,leadEmailNextAt:dateOrText,guestVerification:{bsonType:'object'},publicationEvidence:{bsonType:'object'},photoEmailEvents:{bsonType:'array'},photoEmailPending:{bsonType:'bool'},photoEmailRevision:number,photoEmailNextAt:dateOrText,
    serviceSlug: { bsonType: ['string', 'null'] },
    revealedBy: stringArray,
    creditCost: number,
  }, [
    idIndex,
    idx({ status: 1, createdAt: -1 }),
    idx({ serviceSlug: 1, status: 1 }),
    idx({leadEmailIntentVersion:1,leadEmailRecordedAt:1,leadEmailNextAt:1,leadPublishedAt:1},{name:'lead_email_recovery'}),
    idx({photoEmailPending:1,photoEmailNextAt:1,createdAt:1},{name:'photo_email_recovery'}),
    idx({ location: '2dsphere' }),
  ]),
  login_attempts: spec(['identifier'], { identifier: text, failedCount: number }, [
    idx({ identifier: 1 }, { unique: true, name: 'uniq_login_attempt_identifier' }),
    idx({lockoutEmailPending:1,lockoutEmailNextAt:1},{name:'login_lockout_email_recovery'}),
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
    fulfillmentVersion:number,fulfillmentState:text,receiptIntentVersion:number,receiptOutboxId:text,receiptOutboxRecordedAt:dateOrText,
  }, [
    idIndex,
    // Pre-provider checkout intents have no sessionId yet. Multiple pending
    // intents must coexist; real session identity is still unique.
    idx({ sessionId: 1 }, { unique: true, partialFilterExpression:{sessionId:{$type:'string'}}, name: 'uniq_payment_session' }),
    idx({receiptIntentVersion:1,fulfillmentState:1,receiptOutboxRecordedAt:1,receiptOutboxNextAt:1,verifiedAt:1},{name:'payment_receipt_recovery'}),
  ]),
  policy_versions: spec(['id'], { version: text, effectiveAt: dateOrText }, [idIndex]),
  pricing_overrides: spec(['id', 'creditCost', 'active'], { tradeId:{bsonType:['string','null']},skillId:{bsonType:['string','null']},serviceSlug: { bsonType: ['string', 'null'] }, zip: { bsonType: ['string', 'null'] }, creditCost: number, active: { bsonType: 'bool' } }, [
    idIndex,
    idx({ serviceSlug: 1, skillId:1, zip: 1 }, { unique: true, partialFilterExpression: { active: true }, name: 'uniq_active_trade_skill_pricing_override' }),
  ]),
  pro_doc_templates: spec(['id'], { proId: text, title: text }, [idIndex]),
  pro_notes: spec(['id', 'proId'], { proId: text, title: text }, [
    idIndex,
    idx({ proId: 1, updatedAt: -1 }),
  ]),
  pro_profiles: spec(['id', 'userId'], {
    userId: text,
    credits: number,
    lowCreditEmailState:{bsonType:'object'},
    services: stringArray,
    serviceIds: stringArray,
    skillIds: stringArray,
    qualifications:{bsonType:'array'},taxonomyVersion:number,
  }, [
    idIndex,
    idx({ userId: 1 }, { unique: true, name: 'uniq_pro_user' }),
    idx({ referralCode: 1 }, { unique: true, sparse: true, name: 'uniq_pro_referral_code' }),
    idx({ industryId: 1 }),
    idx({credits:1,'lowCreditEmailState.low':1,'lowCreditEmailState.threshold':1},{name:'low_credit_observation'}),
    idx({'lowCreditEmailState.pending':1,'lowCreditEmailState.nextAt':1},{name:'low_credit_email_recovery'}),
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
  quotes: spec(['id'], { proId: text, status: text, total: number, lineItems: { bsonType: 'array' },quoteEmailIntent:{bsonType:'object'},quoteEmailRecordedAt:dateOrText,quoteEmailNextAt:dateOrText ,communicationEmailIntent:{bsonType:'object'},communicationEmailRecordedAt:dateOrText,communicationEmailNextAt:dateOrText}, [
    idx({'communicationEmailIntent.version':1,communicationEmailRecordedAt:1,communicationEmailNextAt:1,'communicationEmailIntent.at':1},{name:'quote_received_email_recovery'}),
    idIndex,
    idx({'quoteEmailIntent.version':1,quoteEmailRecordedAt:1,quoteEmailNextAt:1,createdAt:1},{name:'quote_email_recovery'}),
    idx({ proId: 1, createdAt: -1 }),
  ]),
  recurring_invoices: spec(['id', 'proId'], { proId: text, status: text }, [idIndex]),
  refund_decisions: spec(['id', 'leadId', 'proId', 'status'], { leadId: text, proId: text, status: text, refundCredits: number }, [idIndex]),
  reviews: spec(['id', 'proId', 'rating'], { proId: text, rating: number }, [idIndex]),
  schedule_slots: spec(['id', 'proId', 'date', 'startTime'], { proId: text, date: dateOrText, startTime: text }, [
    idIndex,
    idx({ proId: 1, date: 1, startTime: 1 }),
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
  users: spec(['id', 'email', 'role'], { email: text, role: text, name: text, password: text,welcomeEmailIntent:{bsonType:'object'},welcomeEmailPending:{bsonType:'bool'},securityEmailIntent:{bsonType:'object'},securityEmailPending:{bsonType:'bool'} }, [
    idx({welcomeEmailPending:1,verifiedEmail:1,welcomeEmailNextAt:1,createdAt:1},{name:'welcome_email_recovery'}),
    idx({approvalEmailPending:1,verifiedEmail:1,approvalEmailNextAt:1,createdAt:1},{name:'approval_email_recovery'}),
    idx({securityEmailPending:1,securityEmailNextAt:1,passwordChangedAt:1},{name:'security_email_recovery'}),
    idIndex,
    idx({ email: 1 }, { unique: true, name: 'uniq_user_email' }),
  ]),
};

export const STAGING_COLLECTION_SPECS = Object.freeze(
  Object.fromEntries(
    Object.entries(appSpecs).map(([name, value]) => [
      name,
      Object.freeze({
        validator: value.validator || generic,
        indexes: Object.freeze(value.indexes || []),
      }),
    ]),
  ),
);

export const STAGING_COLLECTION_NAMES = Object.freeze(Object.keys(STAGING_COLLECTION_SPECS).sort());

// These references are intentionally not provisioned: categories is a legacy
// migration-only alias, demo_initialization is for disposable demo seeding, and
// migrations is a read-only historical ledger because the migration runner is disabled.
export const STAGING_COLLECTION_EXCLUSIONS = Object.freeze({
  categories: 'legacy taxonomy alias; referenced only by disabled historical migrations',
  demo_initialization: 'disposable demo-seed claim; managed staging never runs demo seeding',
  migrations: 'historical migration ledger; runner is disabled and must not be replayed',
});
export const PRESERVED_NON_PROVISIONED_COLLECTIONS = Object.freeze(Object.keys(STAGING_COLLECTION_EXCLUSIONS));
export const STAGING_METADATA_COLLECTIONS = Object.freeze([
  'infrastructure_checks',
]);

export const STAGING_READINESS_CLAIM_ID = 'synthetic-readiness-v2';
export const STAGING_READINESS_VERSION = 2;
export const STAGING_PROVISIONING_ID = 'pl-staging-acceptance-v1';
},
        attempts:{bsonType:['int','long'],minimum:0},
        reservedMicroUsd:{bsonType:['int','long'],minimum:0},
        createdAt:{bsonType:'date'},
      },
    }},
    indexes:[idx({day:1},{name:'places_usage_day_review'})],
  },
  // Preserve daily quota and billing evidence for owner-reviewed disposition.
  ai_classification_usage: spec([], {
    _id:{bsonType:'string'},day:{bsonType:'string',pattern:'^[0-9]{4}-[0-9]{2}-[0-9]{2}$'},
    scope:{enum:['account','global']},attempts:{bsonType:['int','long'],minimum:0},
    minutes:{bsonType:'object',additionalProperties:{bsonType:['int','long'],minimum:0}},
    responses:{bsonType:['int','long'],minimum:0},prompt_tokens:{bsonType:['int','long'],minimum:0},
    completion_tokens:{bsonType:['int','long'],minimum:0},total_tokens:{bsonType:['int','long'],minimum:0},
    unknown_usage_responses:{bsonType:['int','long'],minimum:0},
  },[idx({scope:1,day:1},{name:'ai_usage_scope_day_review'})]),
  appointments: spec(['id'], { proId: text, clientId: text, slotId: text, status: text,lifecycleEmailIntent:{bsonType:'object'},lifecycleEmailPending:{bsonType:'bool'} }, [
    idIndex,
    idx({lifecycleEmailPending:1,'lifecycleEmailIntent.version':1,lifecycleEmailNextAt:1,'lifecycleEmailIntent.at':1},{name:'appointment_lifecycle_email_recovery'}),
  ]),
  audit_logs: spec(['id'], { actorId: text, action: text }, [idIndex]),
  chat_messages: spec(['id'], { roomId: text, senderId: text, text ,communicationEmailIntent:{bsonType:'object'},communicationEmailRecordedAt:dateOrText,communicationEmailNextAt:dateOrText}, [
    idx({'communicationEmailIntent.version':1,communicationEmailRecordedAt:1,communicationEmailNextAt:1,'communicationEmailIntent.at':1},{name:'chat_email_recovery'}),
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
  disputes: spec(['id'], { clientId: text, proId: text, status: text,disputeEmailVersion:number,disputeEmailEvents:{bsonType:'array'} }, [
    idIndex,idx({disputeEmailVersion:1,'disputeEmailEvents.recordedAt':1,createdAt:1},{name:'dispute_email_recovery'}),
  ]),
  email_logs: spec(['id'], { to: text, subject: text, status: text }, [idIndex]),
  // Deterministic _id is the cross-language receipt event identity. No TTL:
  // retained accepted/uncertain records prevent accidental historical replay.
  email_outbox: spec([], { name:text,eventId:text,userId:text,status:text,attempts:number,
    receiptVersion:number,jobEventVersion:number,disputeEventVersion:number,leadEventVersion:number,photoEventVersion:number,quoteEventVersion:number,lifecycleEventVersion:number,communicationEventVersion:number,accountEventVersion:number,liveMode:{bsonType:'bool'},nextAt:dateOrText,leaseUntil:dateOrText }, [
    idx({name:1,receiptVersion:1,status:1,attempts:1,nextAt:1,createdAt:1},{name:'receipt_outbox_pending'}),
    idx({name:1,receiptVersion:1,status:1,leaseUntil:1},{name:'receipt_outbox_expired_lease'}),
    idx({name:1,jobEventVersion:1,status:1,attempts:1,nextAt:1,createdAt:1},{name:'job_outbox_pending'}),
    idx({name:1,jobEventVersion:1,status:1,leaseUntil:1},{name:'job_outbox_expired_lease'}),
    idx({name:1,disputeEventVersion:1,status:1,attempts:1,nextAt:1,createdAt:1},{name:'dispute_outbox_pending'}),
    idx({name:1,disputeEventVersion:1,status:1,leaseUntil:1},{name:'dispute_outbox_expired_lease'}),
    idx({name:1,leadEventVersion:1,status:1,attempts:1,nextAt:1,createdAt:1},{name:'lead_outbox_pending'}),
    idx({name:1,leadEventVersion:1,status:1,leaseUntil:1},{name:'lead_outbox_expired_lease'}),
    idx({name:1,photoEventVersion:1,status:1,attempts:1,nextAt:1,createdAt:1},{name:'photo_outbox_pending'}),
    idx({name:1,photoEventVersion:1,status:1,leaseUntil:1},{name:'photo_outbox_expired_lease'}),
    idx({name:1,quoteEventVersion:1,status:1,attempts:1,nextAt:1,createdAt:1},{name:'quote_outbox_pending'}),
    idx({name:1,quoteEventVersion:1,status:1,leaseUntil:1},{name:'quote_outbox_expired_lease'}),
    idx({name:1,lifecycleEventVersion:1,status:1,attempts:1,nextAt:1,createdAt:1},{name:'lifecycle_outbox_pending'}),
    idx({name:1,lifecycleEventVersion:1,status:1,leaseUntil:1},{name:'lifecycle_outbox_expired_lease'}),
    idx({name:1,communicationEventVersion:1,status:1,attempts:1,nextAt:1,createdAt:1},{name:'communication_outbox_pending'}),
    idx({name:1,communicationEventVersion:1,status:1,leaseUntil:1},{name:'communication_outbox_expired_lease'}),
    idx({name:1,accountEventVersion:1,status:1,attempts:1,nextAt:1,createdAt:1},{name:'account_outbox_pending'}),
    idx({name:1,accountEventVersion:1,status:1,leaseUntil:1},{name:'account_outbox_expired_lease'}),
  ]),
  account_verifications: spec([], {state:text,expiresAt:dateOrText,attempts:number}, []),
  // Calendar lock ownership is retained on ambiguous interruption. Never expire it automatically.
  calendar_write_locks: spec([], {owner:text,createdAt:dateOrText}, []),
  admin_credit_adjustments: spec([], {proId:text,userId:text,state:text,amount:number,nextAttemptAt:dateOrText}, [
    idx({state:1,nextAttemptAt:1,createdAt:1},{name:'admin_adjustment_recovery'}),
  ]),
  document_deliveries: spec([], {kind:text,logicalId:text,proId:text,actorId:text,state:text}, [
    idx({proId:1,state:1,createdAt:1},{name:'document_delivery_review'}),
  ]),
  financial_review_runs: spec([], {actorId:text,version:number}, [
    idx({createdAt:-1},{name:'financial_review_recent'}),
  ]),
  lead_purchase_claims: spec([], {leadId:text,proId:text,userId:text,state:text,cost:number,bonus:number,mode:text,nextAttemptAt:dateOrText,guaranteeDueAt:dateOrText,communicationEmailIntent:{bsonType:'object'},communicationEmailRecordedAt:dateOrText,communicationEmailNextAt:dateOrText}, [
    idx({'communicationEmailIntent.version':1,communicationEmailRecordedAt:1,communicationEmailNextAt:1,'communicationEmailIntent.at':1},{name:'match_email_recovery'}),
    idx({state:1,nextAttemptAt:1,createdAt:1},{name:'lead_claim_recovery'}),
    idx({state:1,guaranteeDueAt:1},{name:'lead_claim_guarantee_due'}),
  ]),
  payment_reversal_events: spec([], {eventId:text,sessionId:text,proId:text,state:text,liveMode:{bsonType:'bool'},amountCents:number}, [
    idx({liveMode:1,eventId:1},{unique:true,partialFilterExpression:{liveMode:{$type:'bool'},eventId:{$type:'string'}},name:'uniq_reversal_mode_event'}),
    idx({state:1,settlementNextAt:1,createdAt:1},{name:'reversal_recovery'}),
  ]),
  referral_redemptions: spec([], {profileId:text,userId:text,referrerId:text,state:text,nextAttemptAt:dateOrText}, [
    idx({state:1,nextAttemptAt:1,createdAt:1},{name:'referral_recovery'}),
  ]),
  refund_claims: spec([], {leadId:text,proId:text,userId:text,state:text,amount:number,nextAttemptAt:dateOrText}, [
    idx({state:1,nextAttemptAt:1,createdAt:1},{name:'refund_claim_recovery'}),
  ]),
  estimate_templates: spec(['id'], { proId: text, title: text }, [idIndex]),
  forum_comments: spec(['id'], { postId: text, authorId: text, text }, [idIndex,idx({postId:1,postDocumentId:1,createdAt:1},{name:'forum_comment_identity'})]),
  forum_posts: spec(['id'], { authorId: text, title: text, body: text }, [
    idIndex,
    idx({ industry: 1, isPinned: -1, createdAt: -1 }),
    idx({'forumAuditPending.0':1},{name:'forum_audit_recovery'}),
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
  jobs: spec(['id'], { serviceSlug: text, status: text,jobPostedIntentVersion:number,jobPostedOutboxRecordedAt:dateOrText,jobPostedOutboxNextAt:dateOrText,lifecycleEmailIntent:{bsonType:'object'},lifecycleEmailPending:{bsonType:'bool'} }, [
    idIndex,
    idx({lifecycleEmailPending:1,'lifecycleEmailIntent.version':1,lifecycleEmailNextAt:1,'lifecycleEmailIntent.at':1},{name:'job_lifecycle_email_recovery'}),
    idx({jobPostedIntentVersion:1,jobPostedOutboxRecordedAt:1,jobPostedOutboxNextAt:1,createdAt:1},{name:'job_email_recovery'}),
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
    tradeId:text,requiredSkillIds:stringArray,leadEmailIntentVersion:number,leadEmailRecipients:{bsonType:'array'},leadEmailRecordedAt:dateOrText,leadEmailNextAt:dateOrText,guestVerification:{bsonType:'object'},publicationEvidence:{bsonType:'object'},photoEmailEvents:{bsonType:'array'},photoEmailPending:{bsonType:'bool'},photoEmailRevision:number,photoEmailNextAt:dateOrText,
    serviceSlug: { bsonType: ['string', 'null'] },
    revealedBy: stringArray,
    creditCost: number,
  }, [
    idIndex,
    idx({ status: 1, createdAt: -1 }),
    idx({ serviceSlug: 1, status: 1 }),
    idx({leadEmailIntentVersion:1,leadEmailRecordedAt:1,leadEmailNextAt:1,leadPublishedAt:1},{name:'lead_email_recovery'}),
    idx({photoEmailPending:1,photoEmailNextAt:1,createdAt:1},{name:'photo_email_recovery'}),
    idx({ location: '2dsphere' }),
  ]),
  login_attempts: spec(['identifier'], { identifier: text, failedCount: number }, [
    idx({ identifier: 1 }, { unique: true, name: 'uniq_login_attempt_identifier' }),
    idx({lockoutEmailPending:1,lockoutEmailNextAt:1},{name:'login_lockout_email_recovery'}),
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
    fulfillmentVersion:number,fulfillmentState:text,receiptIntentVersion:number,receiptOutboxId:text,receiptOutboxRecordedAt:dateOrText,
  }, [
    idIndex,
    // Pre-provider checkout intents have no sessionId yet. Multiple pending
    // intents must coexist; real session identity is still unique.
    idx({ sessionId: 1 }, { unique: true, partialFilterExpression:{sessionId:{$type:'string'}}, name: 'uniq_payment_session' }),
    idx({receiptIntentVersion:1,fulfillmentState:1,receiptOutboxRecordedAt:1,receiptOutboxNextAt:1,verifiedAt:1},{name:'payment_receipt_recovery'}),
  ]),
  policy_versions: spec(['id'], { version: text, effectiveAt: dateOrText }, [idIndex]),
  pricing_overrides: spec(['id', 'creditCost', 'active'], { tradeId:{bsonType:['string','null']},skillId:{bsonType:['string','null']},serviceSlug: { bsonType: ['string', 'null'] }, zip: { bsonType: ['string', 'null'] }, creditCost: number, active: { bsonType: 'bool' } }, [
    idIndex,
    idx({ serviceSlug: 1, skillId:1, zip: 1 }, { unique: true, partialFilterExpression: { active: true }, name: 'uniq_active_trade_skill_pricing_override' }),
  ]),
  pro_doc_templates: spec(['id'], { proId: text, title: text }, [idIndex]),
  pro_notes: spec(['id', 'proId'], { proId: text, title: text }, [
    idIndex,
    idx({ proId: 1, updatedAt: -1 }),
  ]),
  pro_profiles: spec(['id', 'userId'], {
    userId: text,
    credits: number,
    lowCreditEmailState:{bsonType:'object'},
    services: stringArray,
    serviceIds: stringArray,
    skillIds: stringArray,
    qualifications:{bsonType:'array'},taxonomyVersion:number,
  }, [
    idIndex,
    idx({ userId: 1 }, { unique: true, name: 'uniq_pro_user' }),
    idx({ referralCode: 1 }, { unique: true, sparse: true, name: 'uniq_pro_referral_code' }),
    idx({ industryId: 1 }),
    idx({credits:1,'lowCreditEmailState.low':1,'lowCreditEmailState.threshold':1},{name:'low_credit_observation'}),
    idx({'lowCreditEmailState.pending':1,'lowCreditEmailState.nextAt':1},{name:'low_credit_email_recovery'}),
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
  quotes: spec(['id'], { proId: text, status: text, total: number, lineItems: { bsonType: 'array' },quoteEmailIntent:{bsonType:'object'},quoteEmailRecordedAt:dateOrText,quoteEmailNextAt:dateOrText ,communicationEmailIntent:{bsonType:'object'},communicationEmailRecordedAt:dateOrText,communicationEmailNextAt:dateOrText}, [
    idx({'communicationEmailIntent.version':1,communicationEmailRecordedAt:1,communicationEmailNextAt:1,'communicationEmailIntent.at':1},{name:'quote_received_email_recovery'}),
    idIndex,
    idx({'quoteEmailIntent.version':1,quoteEmailRecordedAt:1,quoteEmailNextAt:1,createdAt:1},{name:'quote_email_recovery'}),
    idx({ proId: 1, createdAt: -1 }),
  ]),
  recurring_invoices: spec(['id', 'proId'], { proId: text, status: text }, [idIndex]),
  refund_decisions: spec(['id', 'leadId', 'proId', 'status'], { leadId: text, proId: text, status: text, refundCredits: number }, [idIndex]),
  reviews: spec(['id', 'proId', 'rating'], { proId: text, rating: number }, [idIndex]),
  schedule_slots: spec(['id', 'proId', 'date', 'startTime'], { proId: text, date: dateOrText, startTime: text }, [
    idIndex,
    idx({ proId: 1, date: 1, startTime: 1 }),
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
  users: spec(['id', 'email', 'role'], { email: text, role: text, name: text, password: text,welcomeEmailIntent:{bsonType:'object'},welcomeEmailPending:{bsonType:'bool'},securityEmailIntent:{bsonType:'object'},securityEmailPending:{bsonType:'bool'} }, [
    idx({welcomeEmailPending:1,verifiedEmail:1,welcomeEmailNextAt:1,createdAt:1},{name:'welcome_email_recovery'}),
    idx({approvalEmailPending:1,verifiedEmail:1,approvalEmailNextAt:1,createdAt:1},{name:'approval_email_recovery'}),
    idx({securityEmailPending:1,securityEmailNextAt:1,passwordChangedAt:1},{name:'security_email_recovery'}),
    idIndex,
    idx({ email: 1 }, { unique: true, name: 'uniq_user_email' }),
  ]),
};

export const STAGING_COLLECTION_SPECS = Object.freeze(
  Object.fromEntries(
    Object.entries(appSpecs).map(([name, value]) => [
      name,
      Object.freeze({
        validator: value.validator || generic,
        indexes: Object.freeze(value.indexes || []),
      }),
    ]),
  ),
);

export const STAGING_COLLECTION_NAMES = Object.freeze(Object.keys(STAGING_COLLECTION_SPECS).sort());

// These references are intentionally not provisioned: categories is a legacy
// migration-only alias, demo_initialization is for disposable demo seeding, and
// migrations is a read-only historical ledger because the migration runner is disabled.
export const STAGING_COLLECTION_EXCLUSIONS = Object.freeze({
  categories: 'legacy taxonomy alias; referenced only by disabled historical migrations',
  demo_initialization: 'disposable demo-seed claim; managed staging never runs demo seeding',
  migrations: 'historical migration ledger; runner is disabled and must not be replayed',
});
export const PRESERVED_NON_PROVISIONED_COLLECTIONS = Object.freeze(Object.keys(STAGING_COLLECTION_EXCLUSIONS));
export const STAGING_METADATA_COLLECTIONS = Object.freeze([
  'infrastructure_checks',
]);

export const STAGING_READINESS_CLAIM_ID = 'synthetic-readiness-v2';
export const STAGING_READINESS_VERSION = 2;
export const STAGING_PROVISIONING_ID = 'pl-staging-acceptance-v1';

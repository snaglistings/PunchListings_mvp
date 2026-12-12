// Google registration is atomic and follows the same consent/profile/credit rules as signup.
import { randomUUID } from 'node:crypto';
import { googleIdentityKey } from './google-linked-account.mjs';
import { POLICY_SLUGS, acceptancePatch, policyView } from './legal-policies.mjs';

const deny = () => { throw new Error('GOOGLE_REGISTRATION_REJECTED'); };
const text = (value, max) => {
  if (value == null) return '';
  if (typeof value !== 'string' || value.length > max || /[\x00-\x1f\x7f]/.test(value)) deny();
  return value.trim();
};

export function googleRegistrationInput(input) {
  if (!input || !['client', 'pro'].includes(input.role) ||
      !input.agreements || typeof input.agreements !== 'object' ||
      Array.isArray(input.agreements)) deny();
  const allowed = new Set(['role', 'agreements', 'name', 'phone', 'businessName', 'zip', 'referralCode']);
  if (Object.keys(input).some((key) => !allowed.has(key))) deny();
  const agreements = Object.fromEntries(POLICY_SLUGS.map((slug) => [slug, input.agreements[slug]]));
  if (Object.keys(input.agreements).length !== POLICY_SLUGS.length ||
      Object.values(agreements).some((value) => typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value))) deny();
  const normalized = {
    role: input.role,
    agreements,
    name: text(input.name, 120),
    phone: text(input.phone, 40),
    businessName: text(input.businessName, 160),
    zip: text(input.zip, 5),
    referralCode: text(input.referralCode, 36).toUpperCase(),
  };
  if ((normalized.zip && !/^\d{5}$/.test(normalized.zip)) ||
      (normalized.referralCode && !/^PRO-[A-Z0-9]{5,32}$/.test(normalized.referralCode)) ||
      (normalized.role === 'client' && (normalized.businessName || normalized.referralCode))) deny();
  return normalized;
}

export async function registrationPolicies(D, session) {
  const rows = await D.collection('cms_pages').find(
    { slug: { $in: POLICY_SLUGS } }, { session },
  ).toArray();
  if (POLICY_SLUGS.some((slug) => rows.filter((row) => row.slug === slug).length > 1)) deny();
  return POLICY_SLUGS.map((slug) => policyView(slug, rows.find((row) => row.slug === slug)));
}

export async function assertGoogleRegistrationIndexes(D) {
  for (const [collection, field] of [
    ['users', 'email'], ['client_profiles', 'userId'], ['pro_profiles', 'userId'],
  ]) {
    const indexes = await D.collection(collection).listIndexes().toArray();
    if (!indexes.some((index) => index.unique === true &&
        Object.keys(index.key).length === 1 && index.key[field] === 1 &&
        !index.sparse && !index.partialFilterExpression && !index.hidden)) deny();
  }
  const referralIndexes = await D.collection('google_registration_referrals').listIndexes().toArray();
  if (!referralIndexes.some((index) => index.name === '_id_' && index.key._id === 1)) deny();
}

export function registrationRecords(input, identity, {
  passwordHash, location, now = new Date(), userId = randomUUID(), profileId = randomUUID(),
} = {}) {
  const form = googleRegistrationInput(input);
  googleIdentityKey(identity);
  if (typeof identity.email !== 'string' || identity.email.length > 254 ||
      identity.email !== identity.email.trim().toLowerCase() ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identity.email) ||
      typeof passwordHash !== 'string' || !passwordHash.startsWith('$2') ||
      !(now instanceof Date) || !Number.isFinite(now.getTime())) deny();
  const displayName = form.name || identity.email;
  const verifiedAt = new Date(now);
  const [firstName = '', ...lastParts] = displayName.split(/\s+/);
  const lastName = lastParts.join(' ');
  const common = {
    email: identity.email,
    verifiedEmail: identity.mocked !== true,
    verifiedEmailAt: identity.mocked === true ? null : verifiedAt,
    verifiedEmailDestination: identity.mocked === true ? null : identity.email,
  };
  const user = {
    id: userId, name: displayName, ...common, password: passwordHash,
    firstName, lastName,
    role: form.role, status: 'active', tokenVersion: 0,
    verifiedPhone: false, isModerator: false, createdAt: verifiedAt,
    welcomeEmailIntent: {
      version: 1, revision: userId, at: verifiedAt,
      role: form.role, destination: identity.email,
    },
    welcomeEmailPending: true,
  };
  if (form.phone) user.phone = form.phone;
  const profile = form.role === 'client'
    ? {
      id: profileId, userId, firstName, lastName,
      street: '', address2: '', city: '', state: '', zipcode: form.zip,
      phone: form.phone, email: identity.email, inspirationImages: [], favorites: [], moodboard: [],
    }
    : {
      id: profileId, userId,
      businessName: form.businessName || displayName, ownerName: displayName,
      firstName, lastName, phone: form.phone, email: identity.email,
      street: '', city: '', state: '', zipcode: form.zip,
      businessStreet: '', businessCity: '', businessState: '', businessZipcode: form.zip,
      businessPhone: '', businessEmail: '', profileImage: '', businessImage: '',
      sameAsHomeAddress: false, avatarUrl: '',
      bio: 'Welcome to Punchlistings!', services: [], serviceIds: [],
      zip: form.zip || '30303', lat: location?.lat, lng: location?.lng,
      hourlyRate: 75, rating: 0, reviewsCount: 0, hireCount: 0, badges: ['Rising Star'],
      portfolio: [], verifiedPhone: false, ...common,
      responseHours: 24, completeness: 40, credits: 20,
      proInsurances: [], proLicenses: [], proCertificates: [], createdAt: verifiedAt,
    };
  if (form.role === 'pro' && (!Number.isFinite(profile.lat) || !Number.isFinite(profile.lng))) deny();
  return { form, user, profile, verifiedAt };
}

export async function registerGoogleAccount(D, session, {
  input, identity, passwordHash, location, now = new Date(),
} = {}) {
  if (!session || typeof session.inTransaction !== 'function' || !session.inTransaction()) deny();
  const form = googleRegistrationInput(input);
  const identityKey = googleIdentityKey(identity);
  const policies = await registrationPolicies(D, session);
  const accepted = acceptancePatch(form.agreements, policies, now);
  if (!accepted) deny();
  const escaped = identity.email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const users = D.collection('users');
  if (await users.findOne({ email: { $regex: `^${escaped}$`, $options: 'i' } }, { session }) ||
      await D.collection('google_auth_identities').findOne({ _id: identityKey }, { session })) deny();

  const records = registrationRecords(form, identity, { passwordHash, location, now });
  Object.assign(records.user, accepted, {
    policyAcceptanceHistory: policies.map((policy) => ({
      slug: policy.slug, version: policy.version, at: new Date(now),
    })),
  });
  for (const policy of policies) {
    const { updatedAt, ...archived } = policy;
    await D.collection('policy_versions').updateOne(
      { _id: policy.version },
      { $setOnInsert: { ...archived, ...(updatedAt != null ? { updatedAt } : {}), archivedAt: new Date(now) } },
      { upsert: true, session },
    );
  }
  const userResult = await users.insertOne(records.user, { session });
  const profileResult = await D.collection(
    form.role === 'pro' ? 'pro_profiles' : 'client_profiles',
  ).insertOne(records.profile, { session });

  await D.collection('google_auth_identities').insertOne({
    _id: identityKey, issuer: identity.issuer, subject: identity.subject,
    userId: records.user.id, userRecordId: userResult.insertedId,
    accountTokenVersion: 0, status: 'linked', revokedAt: null,
    linkedAt: new Date(now),
    ...(identity.mocked === true ? { mocked: true, mode: 'mock' } : {}),
  }, { session });

  if (form.role === 'pro') {
    const txId = `welcome-bonus:${records.profile.id}`;
    await D.collection('credits_transactions').insertOne({
      _id: txId, id: txId, proId: records.profile.id, userId: records.user.id,
      type: 'welcome_bonus', amount: 20, balanceAfter: 20,
      description: 'Welcome bonus credits', status: 'paid', createdAt: new Date(now),
    }, { session });
    if (form.referralCode) {
      await D.collection('google_registration_referrals').insertOne({
        _id: records.user.id, userId: records.user.id,
        profileId: records.profile.id,
        userRecordId: userResult.insertedId, profileRecordId: profileResult.insertedId,
        code: form.referralCode, status: 'pending', attempts: 0, createdAt: new Date(now),
      }, { session });
    }
  }
  return { ...records.user, _id: userResult.insertedId };
}

// Durable follow-up intent lets the existing referral ledger safely finish after a transient error.
export async function recoverGoogleRegistrationReferral(D, userId, redeemReferral) {
  const intents = D.collection('google_registration_referrals');
  const row = await intents.findOne({ _id: userId, status: 'pending' });
  if (!row) return false;
  const users = await D.collection('users').find({ id: row.userId }).limit(2).toArray();
  const profiles = await D.collection('pro_profiles').find({ id: row.profileId }).limit(2).toArray();
  const sameId = (left, right) => left != null && right != null &&
    (left === right || (typeof left.equals === 'function' && left.equals(right)));
  if (row.userId !== userId || users.length !== 1 || users[0].role !== 'pro' ||
      (users[0].status != null && users[0].status !== 'active') ||
      profiles.length !== 1 || profiles[0].userId !== userId ||
      !sameId(users[0]._id, row.userRecordId) ||
      !sameId(profiles[0]._id, row.profileRecordId) ||
      !/^PRO-[A-Z0-9]{5,32}$/.test(row.code)) deny();
  await redeemReferral(D, users[0], row.profileId, row.code);
  await intents.updateOne(
    { _id: userId, status: 'pending', profileId: row.profileId, code: row.code },
    { $set: { status: 'completed', completedAt: new Date() }, $unset: { nextAttemptAt: 1, lastError: 1 } },
  );
  return true;
}

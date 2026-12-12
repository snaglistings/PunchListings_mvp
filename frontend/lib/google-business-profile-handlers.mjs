import { randomUUID } from 'node:crypto';
import {
  googleAuthorizationUrl, googleOidcConfig, exchangeGoogleBusinessCode,
  googleRequestMatchesOrigin, googleRequestOrigin,
} from './google-oidc.mjs';
import {
  consumeGoogleState, createGoogleState, oauthCookie, readOAuthCookie,
  readOAuthJson, reserveOAuthCallback, reserveOAuthStart,
} from './google-oauth-state.mjs';
import { assertGoogleAuthIndexes } from './google-auth-schema.mjs';
import { contactVerified } from './account-verification.mjs';
import { currentPolicies, hasCurrentAcceptance } from './legal-policies.mjs';
import { withGoogleRegistrationTransaction } from './mongodb.js';
import {
  decryptGoogleRefreshToken, encryptGoogleRefreshToken,
} from './google-business-profile-crypto.mjs';
import {
  googleBusinessErrorResponse, googleBusinessMockLocations, googleBusinessProfileConfig,
  GoogleBusinessProfileError, listGoogleBusinessLocations, listGoogleBusinessReviews,
  refreshGoogleBusinessAccessToken, revokeGoogleBusinessToken, googleMapsLocationUrl,
} from './google-business-profile-provider.mjs';

const noStoreHeaders = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' };
const json = (body, status = 200) => Response.json(body, { status, headers: noStoreHeaders });
const deny = () => { throw new GoogleBusinessProfileError('GOOGLE_BUSINESS_REJECTED', 403); };
const sameId = (left, right) => left != null && right != null &&
  (left === right || (typeof left.equals === 'function' && left.equals(right)));
const profileRevision = (profile) => typeof profile?.revision === 'string' ? profile.revision : null;
const currentPendingRevisionMismatch = (profile, pending) =>
  pending.expectedRevision !== profileRevision(profile);
const unique = async (D, collection, query, session) => {
  const rows = await D.collection(collection).find(query, { session }).limit(2).toArray();
  return rows.length === 1 ? rows[0] : null;
};

function originMatches(req, config) {
  const origin = req.headers.get('origin');
  const requestOrigin = googleRequestOrigin(req);
  if (!config || !requestOrigin) return false;
  if (origin) {
    if (origin !== requestOrigin || !googleRequestMatchesOrigin(req, origin)) return false;
    if (config.mode === 'live') return origin === config.origin;
  } else {
    if (req.headers.get('sec-fetch-site') !== 'same-origin') return false;
    if (config.mode === 'live' && requestOrigin !== config.origin) return false;
  }
  try {
    const parsed = new URL(requestOrigin);
    return parsed.protocol === 'https:' ||
      (parsed.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname));
  } catch {
    return false;
  }
}

async function currentPro(D, actor, session) {
  if (!actor || actor.role !== 'pro' || typeof actor.id !== 'string') deny();
  const user = await unique(D, 'users', { id: actor.id }, session);
  if (!user || user._id == null || user.email !== actor.email || user.role !== 'pro' ||
      (user.status != null && user.status !== 'active') ||
      !Number.isSafeInteger(user.tokenVersion ?? 0) ||
      (user.tokenVersion ?? 0) !== (actor.tokenVersion ?? 0) ||
      !contactVerified(user, 'email')) deny();
  const emailOwner = await unique(D, 'users', { email: user.email }, session);
  if (!sameId(emailOwner?._id, user._id)) deny();
  const profiles = await D.collection('pro_profiles').find({ userId: user.id }, { session }).limit(2).toArray();
  if (profiles.length !== 1 || !profiles[0]?._id || typeof profiles[0].id !== 'string') deny();
  return { user, profile: profiles[0] };
}

async function requireCurrentConsent(D, user) {
  if (!hasCurrentAcceptance(user, await currentPolicies(D))) {
    throw new GoogleBusinessProfileError('GOOGLE_BUSINESS_CURRENT_POLICIES_REQUIRED', 409);
  }
}

async function assertBusinessIndexes(D) {
  await assertGoogleAuthIndexes(D);
  const expected = {
    google_business_associations: [
      { key: { userId: 1, status: 1 }, name: 'google_business_user_status' },
      { key: { status: 1, associationExpiresAt: 1 }, name: 'google_business_expiry_review' },
    ],
    google_business_pending: [
      { key: { expiresAt: 1 }, name: 'google_business_pending_expiry', expireAfterSeconds: 0 },
    ],
  };
  for (const [collection, specs] of Object.entries(expected)) {
    const actual = await D.collection(collection).listIndexes().toArray();
    for (const spec of specs) {
      const matches = actual.filter((index) => index.name === spec.name &&
        JSON.stringify(index.key) === JSON.stringify(spec.key) &&
        (!Object.hasOwn(spec, 'expireAfterSeconds') ||
          index.expireAfterSeconds === spec.expireAfterSeconds) &&
        index.unique !== true && index.sparse !== true && index.partialFilterExpression === undefined &&
        index.hidden !== true);
      if (matches.length !== 1) throw new Error('GOOGLE_BUSINESS_STORAGE_UNQUALIFIED');
    }
  }
}

function cleanLocations(locations) {
  if (!Array.isArray(locations) || locations.length > 300) deny();
  return locations.map((item) => ({
    accountName: item.accountName,
    accountTitle: item.accountTitle.slice(0, 256),
    locationName: item.locationName,
    locationTitle: item.locationTitle.slice(0, 256),
    placeId: item.placeId || null,
    mocked: item.mocked === true,
  }));
}

function locationResponse(pending) {
  return {
    locations: pending.locations.map((item) => ({
      accountName: item.accountName,
      accountTitle: item.accountTitle,
      locationName: item.locationName,
      locationTitle: item.locationTitle,
      placeId: item.placeId || null,
      mocked: item.mocked === true,
    })),
    mocked: pending.mocked === true,
    expiresAt: pending.expiresAt,
  };
}

function getStateRedirect(config, path) {
  const response = new Response(null, {
    status: 303,
    headers: { ...noStoreHeaders, Location: config.origin + path },
  });
  response.headers.append('Set-Cookie', oauthCookie());
  return response;
}

export function createGoogleBusinessProfileHandlers({
  getDb,
  getSessionUser,
  env = process.env,
  exchange = exchangeGoogleBusinessCode,
  transaction = withGoogleRegistrationTransaction,
  fetchImpl = globalThis.fetch,
} = {}) {
  async function start(req) {
    try {
      const config = googleBusinessProfileConfig(env);
      if (!config) return json({ error: 'Google Business Profile is unavailable' }, 503);
      if (!originMatches(req, config) ||
          !/^application\/json(?:;|$)/i.test(req.headers.get('content-type') || '')) {
        return json({ error: 'Google Business Profile request rejected' }, 403);
      }
      const body = await readOAuthJson(req);
      if (Object.keys(body).length) return json({ error: 'Google Business Profile request rejected' }, 400);
      const D = await getDb();
      await assertBusinessIndexes(D);
      const { user, profile } = await currentPro(D, await getSessionUser(req, D));
      await requireCurrentConsent(D, user);
      const existing = await D.collection('google_business_associations').findOne({
        _id: profile.id,
        userId: user.id,
        userRecordId: user._id,
        status: { $in: ['active', 'revocation_pending'] },
      });
      if (existing?.status === 'revocation_pending' ||
          (existing?.status === 'active' && existing.associationExpiresAt instanceof Date &&
            existing.associationExpiresAt > new Date())) {
          return json({ error: 'GOOGLE_BUSINESS_ALREADY_CONNECTED' }, 409);
      }
      const now = Date.now();
      if (!await reserveOAuthStart(D, now) || !await reserveOAuthStart(D, now, user.id)) {
        return json({ error: 'Too many connection attempts' }, 429);
      }
      if (config.mode === 'mock') {
        const pending = {
          _id: profile.id,
          pendingId: randomUUID(),
          userId: user.id,
          userRecordId: user._id,
          profileId: profile.id,
          profileRecordId: profile._id,
          expectedRevision: profileRevision(profile),
          googleSubject: 'synthetic-business-subject',
          googleEmail: 'synthetic-business@example.invalid',
          mode: 'mock',
          mocked: true,
          status: 'pending',
          locations: cleanLocations(googleBusinessMockLocations()),
          createdAt: new Date(now),
          expiresAt: new Date(now + 10 * 60 * 1000),
        };
        await D.collection('google_business_pending').replaceOne(
          { _id: profile.id }, pending, { upsert: true },
        );
        return json({ ok: true, mocked: true, selectionRequired: true });
      }
      const challenge = await createGoogleState(D, {
        purpose: 'business',
        role: 'pro',
        actor: user,
        profile,
        placeId: 'business-location-selection-pending',
        publicDisplayApproved: false,
        expectedRevision: profileRevision(profile),
        now,
      });
      const oauthConfig = googleOidcConfig(env, 'business');
      const response = json({
        authorizationUrl: googleAuthorizationUrl(oauthConfig, challenge, 'business'),
      });
      response.headers.append('Set-Cookie', oauthCookie(challenge.browserBinding));
      return response;
    } catch (error) {
      const safe = googleBusinessErrorResponse(error);
      return json({ error: safe.code }, safe.status);
    }
  }

  async function callback(req) {
    let config;
    try { config = googleBusinessProfileConfig(env); } catch {}
    if (!config || config.mode !== 'live') {
      return json({ error: 'Google Business Profile is unavailable' }, 503);
    }
    const redirect = (path) => getStateRedirect(config, path);
    let exchanged = null;
    let pendingSaved = false;
    try {
      const url = new URL(req.url);
      const params = url.searchParams;
      if (!googleRequestMatchesOrigin(req, config.origin) ||
          url.pathname !== '/api/auth/google/business/callback' ||
          params.getAll('state').length !== 1 || params.getAll('code').length !== 1 ||
          params.has('error')) deny();
      const browserBinding = readOAuthCookie(req);
      if (!browserBinding) deny();
      const D = await getDb();
      await assertBusinessIndexes(D);
      const { user, profile } = await currentPro(D, await getSessionUser(req, D));
      await requireCurrentConsent(D, user);
      const state = await consumeGoogleState(D, {
        state: params.get('state'),
        browserBinding,
        purpose: 'business',
      });
      if (state.role !== 'pro' || state.userId !== user.id ||
          !sameId(state.userRecordId, user._id) || state.email !== user.email ||
          state.tokenVersion !== (user.tokenVersion ?? 0) ||
          state.profileId !== profile.id || !sameId(state.profileRecordId, profile._id) ||
          state.expectedRevision !== profileRevision(profile) ||
          !await reserveOAuthCallback(D, Date.now(), user.id)) deny();
      exchanged = await exchange({
        code: params.get('code'),
        verifier: state.verifier,
        nonce: state.nonce,
        env,
        fetchImpl,
      });
      if (!exchanged?.identity?.subject || exchanged.identity.emailVerified !== true ||
          typeof exchanged.accessToken !== 'string' || !exchanged.accessToken ||
          typeof exchanged.refreshToken !== 'string' || !exchanged.refreshToken) deny();
      const encrypted = encryptGoogleRefreshToken(exchanged.refreshToken, {
        userRecordId: user._id,
        profileId: profile.id,
      }, env);
      const now = new Date();
      await D.collection('google_business_pending').replaceOne(
        { _id: profile.id },
        {
          _id: profile.id,
          pendingId: randomUUID(),
          userId: user.id,
          userRecordId: user._id,
          profileId: profile.id,
          profileRecordId: profile._id,
          expectedRevision: state.expectedRevision,
          googleSubject: exchanged.identity.subject,
          googleEmail: exchanged.identity.email,
          mode: 'live',
          mocked: false,
          status: 'pending',
          locations: [],
          ...encrypted,
          createdAt: now,
          expiresAt: new Date(now.getTime() + 10 * 60 * 1000),
        },
        { upsert: true },
      );
      pendingSaved = true;
      return redirect('/pro/dashboard?businessProfile=select');
    } catch {
      if (exchanged?.refreshToken && !pendingSaved) {
        try { await revokeGoogleBusinessToken(exchanged.refreshToken, { fetchImpl }); } catch {}
      }
      return redirect('/pro/dashboard?businessProfile=unavailable');
    }
  }

  async function locations(req) {
    try {
      const config = googleBusinessProfileConfig(env);
      if (!config || !originMatches(req, config)) return json({ error: 'Google Business Profile unavailable' }, 503);
      const D = await getDb();
      await assertBusinessIndexes(D);
      const { user, profile } = await currentPro(D, await getSessionUser(req, D));
      const pending = await D.collection('google_business_pending').findOne({
        _id: profile.id,
        userId: user.id,
        userRecordId: user._id,
        profileRecordId: profile._id,
        status: 'pending',
        expiresAt: { $gt: new Date() },
      });
      if (!pending) return json({ error: 'GOOGLE_BUSINESS_SELECTION_EXPIRED' }, 404);
      if (pending.mode === 'live') {
        const refreshToken = decryptGoogleRefreshToken(pending, {
          userRecordId: user._id,
          profileId: profile.id,
        }, env);
        const accessToken = await refreshGoogleBusinessAccessToken({ refreshToken, env, fetchImpl });
        const freshLocations = cleanLocations(await listGoogleBusinessLocations(accessToken, { fetchImpl }));
        const updated = await D.collection('google_business_pending').updateOne({
          _id: profile.id,
          pendingId: pending.pendingId,
          userId: user.id,
          userRecordId: user._id,
          status: 'pending',
          expiresAt: { $gt: new Date() },
        }, { $set: { locations: freshLocations, locationsCheckedAt: new Date() } });
        if (updated.matchedCount !== 1) return json({ error: 'GOOGLE_BUSINESS_SELECTION_EXPIRED' }, 404);
        pending.locations = freshLocations;
      }
      return json(locationResponse(pending));
    } catch (error) {
      const safe = googleBusinessErrorResponse(error);
      return json({ error: safe.code }, safe.status);
    }
  }

  async function select(req) {
    try {
      const config = googleBusinessProfileConfig(env);
      if (!config || !originMatches(req, config) ||
          !/^application\/json(?:;|$)/i.test(req.headers.get('content-type') || '')) {
        return json({ error: 'Google Business Profile request rejected' }, 403);
      }
      const body = await readOAuthJson(req, 4096);
      if (Object.keys(body).sort().join(',') !== 'accountName,locationName' ||
          typeof body.accountName !== 'string' || body.accountName.length > 160 ||
          typeof body.locationName !== 'string' || body.locationName.length > 280) {
        return json({ error: 'Google Business Profile request rejected' }, 400);
      }
      const D = await getDb();
      await assertBusinessIndexes(D);
      const { user, profile } = await currentPro(D, await getSessionUser(req, D));
      await requireCurrentConsent(D, user);
      const pending = await D.collection('google_business_pending').findOne({
        _id: profile.id,
        userId: user.id,
        userRecordId: user._id,
        profileId: profile.id,
        profileRecordId: profile._id,
        status: 'pending',
        expiresAt: { $gt: new Date() },
      });
      if (!pending || !pending.locations.some((item) =>
        item.accountName === body.accountName && item.locationName === body.locationName)) {
        return json({ error: 'GOOGLE_BUSINESS_LOCATION_INVALID' }, 409);
      }
      if (currentPendingRevisionMismatch(profile, pending)) {
        return json({ error: 'GOOGLE_BUSINESS_LOCATION_INVALID' }, 409);
      }
      const selected = pending.locations.find((item) =>
        item.accountName === body.accountName && item.locationName === body.locationName);
      if (pending.mode === 'live') {
        const refreshToken = decryptGoogleRefreshToken(pending, {
          userRecordId: user._id,
          profileId: profile.id,
        }, env);
        const accessToken = await refreshGoogleBusinessAccessToken({ refreshToken, env, fetchImpl });
        const currentLocations = await listGoogleBusinessLocations(accessToken, { fetchImpl });
        if (!currentLocations.some((item) =>
          item.accountName === selected.accountName &&
          item.locationName === selected.locationName &&
          item.placeId === selected.placeId)) {
          return json({ error: 'GOOGLE_BUSINESS_LOCATION_INVALID' }, 409);
        }
      }
      if (typeof transaction !== 'function') deny();
      const now = new Date();
      await transaction(D, async (session) => {
        const fresh = await currentPro(D, user, session);
        await requireCurrentConsent(D, fresh.user);
        if (currentPendingRevisionMismatch(fresh.profile, pending)) deny();
        const currentPending = await D.collection('google_business_pending').findOne({
          _id: profile.id,
          pendingId: pending.pendingId,
          userId: fresh.user.id,
          userRecordId: fresh.user._id,
          profileRecordId: fresh.profile._id,
          status: 'pending',
          expiresAt: { $gt: now },
        }, { session });
        if (!currentPending) deny();
        const associations = D.collection('google_business_associations');
        const existing = await associations.findOne({ _id: profile.id }, { session });
        if (existing && existing.status === 'revocation_pending') deny();
        if (existing && existing.status === 'active' &&
            existing.associationExpiresAt instanceof Date && existing.associationExpiresAt > now) deny();
        const association = {
          _id: fresh.profile.id,
          userId: fresh.user.id,
          userRecordId: fresh.user._id,
          profileId: fresh.profile.id,
          profileRecordId: fresh.profile._id,
          googleSubject: pending.googleSubject,
          googleEmail: pending.googleEmail,
          accountName: selected.accountName,
          locationName: selected.locationName,
          locationTitle: selected.locationTitle,
          placeId: selected.placeId || null,
          mode: pending.mode,
          mocked: pending.mocked === true,
          status: 'active',
          linkedAt: now,
          associationExpiresAt: new Date(now.getTime() + 180 * 24 * 60 * 60 * 1000),
          revokedAt: null,
          ...(pending.mode === 'live' ? {
            refreshTokenEncrypted: pending.refreshTokenEncrypted,
            refreshTokenIv: pending.refreshTokenIv,
            refreshTokenTag: pending.refreshTokenTag,
            refreshTokenKeyVersion: pending.refreshTokenKeyVersion,
          } : {}),
        };
        if (existing) await associations.replaceOne({ _id: fresh.profile.id }, association, { session });
        else await associations.insertOne(association, { session });
        const removed = await D.collection('google_business_pending').deleteOne({
          _id: fresh.profile.id,
          pendingId: pending.pendingId,
          status: 'pending',
        }, { session });
        if (removed.deletedCount !== 1) deny();
      });
      return json({ ok: true, mocked: pending.mocked === true });
    } catch (error) {
      const safe = googleBusinessErrorResponse(error);
      return json({ error: safe.code }, safe.status);
    }
  }

  async function status(req) {
    try {
      const config = googleBusinessProfileConfig(env);
      const D = await getDb();
      await assertBusinessIndexes(D);
      const { user, profile } = await currentPro(D, await getSessionUser(req, D));
      const association = await D.collection('google_business_associations').findOne({
        _id: profile.id,
        userId: user.id,
        userRecordId: user._id,
        profileRecordId: profile._id,
      });
       if (!association) return json({
         connected: false, providerAvailable: Boolean(config), mocked: config?.mode === 'mock',
       });
      const expired = association.associationExpiresAt <= new Date();
      return json({
        connected: ['active', 'revocation_pending'].includes(association.status) &&
          association.associationExpiresAt instanceof Date && !expired,
        providerAvailable: Boolean(config),
        status: !(association.associationExpiresAt instanceof Date) || expired
          ? association.status === 'active' ? 'reauthorization_required' : association.status
          : association.status,
        mocked: association.mocked === true,
        locationTitle: association.locationTitle,
        mapsUrl: association.mocked === true ? null : googleMapsLocationUrl(association.placeId),
        expiresAt: association.associationExpiresAt,
      });
    } catch (error) {
      const safe = googleBusinessErrorResponse(error);
      return json({ error: safe.code }, safe.status);
    }
  }

  async function reviews(req) {
    try {
      const config = googleBusinessProfileConfig(env);
      if (!config) return json({ error: 'GOOGLE_BUSINESS_DISABLED' }, 503);
      const D = await getDb();
      await assertBusinessIndexes(D);
      const { user, profile } = await currentPro(D, await getSessionUser(req, D));
      await requireCurrentConsent(D, user);
      const association = await D.collection('google_business_associations').findOne({
        _id: profile.id,
        userId: user.id,
        userRecordId: user._id,
        profileRecordId: profile._id,
        status: 'active',
      });
      if (!association) return json({ error: 'GOOGLE_BUSINESS_NOT_CONNECTED' }, 404);
      if (!(association.associationExpiresAt instanceof Date) ||
          association.associationExpiresAt <= new Date()) {
        return json({ error: 'GOOGLE_BUSINESS_REAUTH_REQUIRED' }, 409);
      }
      const mapsUrl = association.mocked === true ? null : googleMapsLocationUrl(association.placeId);
      if (!association.mocked && !mapsUrl) {
        throw new GoogleBusinessProfileError('GOOGLE_BUSINESS_SOURCE_LINK_UNAVAILABLE', 409);
      }
      if (association.mode === 'mock') {
        return json({
          mocked: true,
          mapsUrl,
          hasMore: false,
          reviews: [{
            id: 'synthetic-review-1',
            reviewerName: 'Synthetic Reviewer',
            profilePhotoUrl: null,
            rating: 5,
            comment: 'Synthetic preview only; this is not a customer review.',
            createTime: new Date(0).toISOString(),
            updateTime: new Date(0).toISOString(),
          }],
        });
      }
      const refreshToken = decryptGoogleRefreshToken(association, {
        userRecordId: user._id,
        profileId: profile.id,
      }, env);
      const accessToken = await refreshGoogleBusinessAccessToken({ refreshToken, env, fetchImpl });
      const result = await listGoogleBusinessReviews({
        accountName: association.accountName,
        locationName: association.locationName,
        accessToken,
        fetchImpl,
      });
      return json({ mocked: false, mapsUrl, ...result });
    } catch (error) {
      const safe = googleBusinessErrorResponse(error);
      return json({ error: safe.code }, safe.status);
    }
  }

  async function disconnect(req) {
    try {
      if (!originMatches(req, googleBusinessProfileConfig(env))) {
        return json({ error: 'Google Business Profile request rejected' }, 403);
      }
      const D = await getDb();
      await assertBusinessIndexes(D);
      const { user, profile } = await currentPro(D, await getSessionUser(req, D));
      let association = await D.collection('google_business_associations').findOne({
        _id: profile.id,
        userId: user.id,
        userRecordId: user._id,
        profileRecordId: profile._id,
      });
      if (!association || association.status === 'revoked') return json({ ok: true, status: 'revoked' });
      const changed = await D.collection('google_business_associations').updateOne({
        _id: profile.id,
        userId: user.id,
        userRecordId: user._id,
        status: { $in: ['active', 'revocation_pending', 'expired'] },
      }, {
        $set: { status: 'revocation_pending', revocationRequestedAt: new Date() },
      });
      if (changed.modifiedCount !== 1 && association.status !== 'revocation_pending') deny();
      association = await D.collection('google_business_associations').findOne({
        _id: profile.id,
        userId: user.id,
        userRecordId: user._id,
        status: 'revocation_pending',
      });
      if (!association) deny();
      let revoked = association.mode === 'mock';
      if (association.mode === 'live') {
        const config = googleBusinessProfileConfig(env);
        if (config?.mode === 'live') {
          try {
            const refreshToken = decryptGoogleRefreshToken(association, {
              userRecordId: user._id,
              profileId: profile.id,
            }, env);
            revoked = await revokeGoogleBusinessToken(refreshToken, { fetchImpl });
          } catch {
            revoked = false;
          }
        }
      }
      if (revoked) {
        await D.collection('google_business_associations').updateOne({
          _id: profile.id, userId: user.id, status: 'revocation_pending',
        }, {
          $set: { status: 'revoked', revokedAt: new Date() },
          $unset: {
            refreshTokenEncrypted: '', refreshTokenIv: '', refreshTokenTag: '',
            refreshTokenKeyVersion: '', revocationRequestedAt: '',
          },
        });
        return json({ ok: true, status: 'revoked' });
      }
      return json({
        ok: true,
        status: 'revocation_pending',
        message: 'The profile is disconnected here. Google token revocation is pending; retry or revoke access in your Google Account.',
      });
    } catch (error) {
      const safe = googleBusinessErrorResponse(error);
      return json({ error: safe.code }, safe.status);
    }
  }

  return { start, callback, locations, select, status, reviews, disconnect };
}

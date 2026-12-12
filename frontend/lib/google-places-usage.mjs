// Places budget and usage controls. Reservations are durable, account-scoped,
// and require MongoDB transactions; request handlers never create indexes.
import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { Int32 } from 'mongodb';
import { withGoogleRegistrationTransaction } from './mongodb.js';
import { STAGING_COLLECTION_SPECS } from './staging-schema.mjs';

export const PLACES_USAGE_COLLECTION = 'google_places_usage';
export const PLACES_RESERVATION_COLLECTION = 'google_places_reservations';
export const PLACES_USAGE_INDEXES = Object.freeze({
  [PLACES_USAGE_COLLECTION]: [
    { key: { scope: 1, accountKey: 1, day: 1 }, name: 'places_usage_scope_account_day', unique: true },
  ],
  [PLACES_RESERVATION_COLLECTION]: [
    { key: { status: 1, leaseUntil: 1 }, name: 'places_reservation_expired_lease' },
  ],
});

const reject = (code) => { throw Object.assign(new Error(code), { code }); };
const positiveInteger = (value, max = 1_000_000_000) =>
  typeof value === 'string' && /^[1-9][0-9]*$/.test(value) &&
  Number.isSafeInteger(Number(value)) && Number(value) <= max ? Number(value) : null;
const accountHash = (id) => createHash('sha256').update(id).digest('hex');
const dayFor = (date) => date.toISOString().slice(0, 10);
const usageKey = (scope, accountKey, day) => `${scope}:${accountKey ?? 'global'}:${day}`;
const int32 = (value) => new Int32(value);

export function placesBudget(env = process.env) {
  const maxGlobalRequests = positiveInteger(env.GOOGLE_PLACES_MAX_ATTEMPTS_DAILY, 100_000);
  const maxAccountRequests = positiveInteger(env.GOOGLE_PLACES_MAX_ATTEMPTS_PER_ACCOUNT_DAILY, 100);
  const maxAttemptCostMicroUsd = positiveInteger(env.GOOGLE_PLACES_MAX_ATTEMPT_COST_MICROUSD);
  const dailyBudgetMicroUsd = positiveInteger(env.GOOGLE_PLACES_DAILY_BUDGET_MICROUSD);
  const accountBudgetMicroUsd = positiveInteger(env.GOOGLE_PLACES_ACCOUNT_DAILY_BUDGET_MICROUSD);
  if (env.GOOGLE_PLACES_BUDGET_BOUND_APPROVED !== 'true' ||
      [maxGlobalRequests, maxAccountRequests, maxAttemptCostMicroUsd, dailyBudgetMicroUsd, accountBudgetMicroUsd].some((v) => v === null) ||
      maxAttemptCostMicroUsd > dailyBudgetMicroUsd || maxAttemptCostMicroUsd > accountBudgetMicroUsd) {
    reject('PLACES_BUDGET_UNQUALIFIED');
  }
  return Object.freeze({
    maxGlobalRequests, maxAccountRequests, maxAttemptCostMicroUsd,
    dailyBudgetMicroUsd, accountBudgetMicroUsd,
  });
}

export async function assertPlacesUsageStorage(D) {
  if (!D || typeof D.listCollections !== 'function' || typeof D.collection !== 'function') {
    reject('PLACES_USAGE_UNQUALIFIED');
  }
  for (const [name, requiredIndexes] of Object.entries(PLACES_USAGE_INDEXES)) {
    const collections = await D.listCollections({ name }, { nameOnly: false }).toArray();
    const actual = collections.length === 1 && collections[0].type === 'collection'
      ? collections[0].options
      : null;
    const expected = STAGING_COLLECTION_SPECS[name];
    if (!actual || !isDeepStrictEqual(actual.validator, expected.validator) ||
        (actual.validationLevel ?? 'strict') !== 'strict' ||
        (actual.validationAction ?? 'error') !== 'error') reject('PLACES_USAGE_UNQUALIFIED');
    const indexes = await D.collection(name).listIndexes().toArray();
    for (const spec of requiredIndexes) {
      const matches = indexes.filter((index) =>
        index.name === spec.name &&
        isDeepStrictEqual(index.key, spec.key) &&
        (spec.unique !== true || index.unique === true) &&
        index.sparse !== true && index.partialFilterExpression === undefined &&
        index.hidden !== true && !Object.hasOwn(index, 'expireAfterSeconds'));
      if (matches.length !== 1) reject('PLACES_USAGE_UNQUALIFIED');
    }
  }
  return true;
}

async function upsertUsage(collection, scope, accountKey, day, session) {
  const _id = usageKey(scope, accountKey, day);
  try {
    await collection.updateOne(
      { _id },
      { $setOnInsert: {
        _id, day, scope, accountKey, reservedRequests: int32(0), consumedRequests: int32(0),
        reservedMicroUsd: int32(0), spentMicroUsd: int32(0), totalRequests: int32(0),
        totalMicroUsd: int32(0),
        createdAt: new Date(`${day}T00:00:00.000Z`),
      } },
      { upsert: true, session },
    );
  } catch (error) {
    if (error?.code !== 11000) throw error;
  }
  return _id;
}

async function settleReservationInSession(D, reservation, status, session, now) {
  const reservationCollection = D.collection(PLACES_RESERVATION_COLLECTION);
  const result = await reservationCollection.updateOne(
    { _id: reservation._id, status: 'reserved' },
    { $set: { status, settledAt: now } },
    { session },
  );
  if (result.modifiedCount !== 1) return false;
  const old = await reservationCollection.findOne({ _id: reservation._id }, { session });
  if (!old) reject('PLACES_USAGE_UNQUALIFIED');
  const spentRequests = status === 'expired_recovered' ? old.maxAttempts : old.attemptsStarted;
  const spent = spentRequests * old.unitMicroUsd;
  await reservationCollection.updateOne(
    { _id: old._id, status },
    { $set: { spentRequests: int32(spentRequests), spentMicroUsd: int32(spent) } },
    { session },
  );
  const usage = D.collection(PLACES_USAGE_COLLECTION);
  for (const [scope, accountKey] of [['global', null], ['account', old.accountKey]]) {
    const result = await usage.updateOne(
      { _id: usageKey(scope, accountKey, old.day), reservedRequests: { $gte: old.maxAttempts }, reservedMicroUsd: { $gte: old.reservationMicroUsd } },
      { $inc: {
        reservedRequests: int32(-old.maxAttempts),
        consumedRequests: int32(spentRequests),
        reservedMicroUsd: int32(-old.reservationMicroUsd),
        spentMicroUsd: int32(spent),
        totalRequests: int32(-(old.maxAttempts - spentRequests)),
        totalMicroUsd: int32(-(old.reservationMicroUsd - spent)),
      } },
      { session },
    );
    if (result.modifiedCount !== 1) reject('PLACES_USAGE_UNQUALIFIED');
  }
  return true;
}

export async function recoverExpiredPlacesReservations(
  D, { now = new Date(), transactionRunner = withGoogleRegistrationTransaction, limit = 100 } = {},
) {
  await assertPlacesUsageStorage(D);
  if (!(now instanceof Date) || !Number.isFinite(now.getTime()) || !Number.isInteger(limit) || limit < 1 || limit > 500) {
    reject('PLACES_USAGE_UNQUALIFIED');
  }
  const expired = await D.collection(PLACES_RESERVATION_COLLECTION)
    .find({ status: 'reserved', leaseUntil: { $lte: now } })
    .sort({ leaseUntil: 1 })
    .limit(limit)
    .toArray();
  let recovered = 0;
  for (const reservation of expired) {
    const didRecover = await transactionRunner(D, (session) =>
      settleReservationInSession(D, reservation, 'expired_recovered', session, now));
    if (didRecover) recovered += 1;
  }
  return recovered;
}

export async function reservePlacesUsage(
  D, accountId, {
    env = process.env, now = new Date(), transactionRunner = withGoogleRegistrationTransaction,
    maxAttempts = 2, leaseMs = 30_000,
  } = {},
) {
  if (typeof accountId !== 'string' || !accountId || accountId.length > 255 ||
      !(now instanceof Date) || !Number.isFinite(now.getTime()) ||
      maxAttempts !== 2 || !Number.isInteger(leaseMs) || leaseMs < 5_000 || leaseMs > 120_000) {
    reject('PLACES_USAGE_UNQUALIFIED');
  }
  const budget = placesBudget(env);
  await assertPlacesUsageStorage(D);
  await recoverExpiredPlacesReservations(D, { now, transactionRunner });
  const day = dayFor(now);
  const hashedAccount = accountHash(accountId);
  const reservationId = randomUUID();
  const reservationMicroUsd = maxAttempts * budget.maxAttemptCostMicroUsd;
  try {
    const usage = D.collection(PLACES_USAGE_COLLECTION);
    const globalKey = await upsertUsage(usage, 'global', null, day, undefined);
    const accountKey = await upsertUsage(usage, 'account', hashedAccount, day, undefined);
    await transactionRunner(D, async (session) => {
      const globalResult = await usage.updateOne(
        {
          _id: globalKey,
          totalRequests: { $type: ['int', 'long'], $gte: 0, $lte: budget.maxGlobalRequests - maxAttempts },
          totalMicroUsd: { $type: ['int', 'long'], $gte: 0, $lte: budget.dailyBudgetMicroUsd - reservationMicroUsd },
        },
        { $inc: {
          reservedRequests: int32(maxAttempts), reservedMicroUsd: int32(reservationMicroUsd),
          totalRequests: int32(maxAttempts), totalMicroUsd: int32(reservationMicroUsd),
        } },
        { session },
      );
      if (globalResult.modifiedCount !== 1) reject('PLACES_QUOTA_EXHAUSTED');
      const accountResult = await usage.updateOne(
        {
          _id: accountKey,
          totalRequests: { $type: ['int', 'long'], $gte: 0, $lte: budget.maxAccountRequests - maxAttempts },
          totalMicroUsd: { $type: ['int', 'long'], $gte: 0, $lte: budget.accountBudgetMicroUsd - reservationMicroUsd },
        },
        { $inc: {
          reservedRequests: maxAttempts, reservedMicroUsd: reservationMicroUsd,
          totalRequests: maxAttempts, totalMicroUsd: reservationMicroUsd,
        } },
        { session },
      );
      if (accountResult.modifiedCount !== 1) reject('PLACES_QUOTA_EXHAUSTED');
      await D.collection(PLACES_RESERVATION_COLLECTION).insertOne({
        _id: reservationId, day, accountKey: hashedAccount, status: 'reserved',
        maxAttempts: int32(maxAttempts), attemptsStarted: int32(0),
        unitMicroUsd: int32(budget.maxAttemptCostMicroUsd),
        reservationMicroUsd: int32(reservationMicroUsd), leaseUntil: new Date(now.getTime() + leaseMs),
        createdAt: now,
      }, { session });
    });
  } catch (error) {
    if (error?.code === 'PLACES_QUOTA_EXHAUSTED') throw error;
    reject('PLACES_USAGE_UNQUALIFIED');
  }
  return Object.freeze({
    id: reservationId, accountKey: hashedAccount, day, maxAttempts,
    unitMicroUsd: budget.maxAttemptCostMicroUsd,
  });
}

export async function markPlacesAttemptStarted(
  D, reservation, { now = new Date() } = {},
) {
  if (!reservation?.id || !(now instanceof Date) || !Number.isFinite(now.getTime())) reject('PLACES_USAGE_UNQUALIFIED');
  const result = await D.collection(PLACES_RESERVATION_COLLECTION).updateOne(
    { _id: reservation.id, status: 'reserved', attemptsStarted: { $lt: reservation.maxAttempts }, leaseUntil: { $gt: now } },
    { $inc: { attemptsStarted: int32(1) }, $set: { lastAttemptAt: now } },
  );
  if (result.modifiedCount !== 1) reject('PLACES_RESERVATION_EXPIRED');
  return true;
}

export async function settlePlacesUsage(
  D, reservation, { status = 'settled', now = new Date(), transactionRunner = withGoogleRegistrationTransaction } = {},
) {
  if (!reservation?.id || !['settled', 'failed'].includes(status) ||
      !(now instanceof Date) || !Number.isFinite(now.getTime())) reject('PLACES_USAGE_UNQUALIFIED');
  const row = await D.collection(PLACES_RESERVATION_COLLECTION).findOne({ _id: reservation.id, status: 'reserved' });
  if (!row) return false;
  return transactionRunner(D, (session) => settleReservationInSession(D, row, status, session, now));
}

export async function placesUsageDiagnostics(D, { day = dayFor(new Date()) } = {}) {
  await assertPlacesUsageStorage(D);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) reject('PLACES_USAGE_UNQUALIFIED');
  const rows = await D.collection(PLACES_USAGE_COLLECTION).find({ day }, {
    projection: { _id: 0, day: 1, scope: 1, reservedRequests: 1, consumedRequests: 1, reservedMicroUsd: 1, spentMicroUsd: 1 },
  }).toArray();
  const global = rows.find((row) => row.scope === 'global');
  const accounts = rows.filter((row) => row.scope === 'account');
  const pending = await D.collection(PLACES_RESERVATION_COLLECTION).countDocuments({ status: 'reserved', day });
  const expired = await D.collection(PLACES_RESERVATION_COLLECTION).countDocuments({ status: 'expired_recovered', day });
  return Object.freeze({
    day, global: global ? {
      reservedRequests: global.reservedRequests, consumedRequests: global.consumedRequests,
      reservedMicroUsd: global.reservedMicroUsd, spentMicroUsd: global.spentMicroUsd,
    } : null,
    accountCount: accounts.length, pendingReservations: pending, recoveredReservations: expired,
  });
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  MAX_GUEST_VERIFY_ATTEMPTS,
  guestVerificationEnabled,
  stagingGuestTestEnabled,
  issueGuestChallenge,
  sendGuestChallenge,
  verifyGuestLead,
  verifiedGuestEmail,
} from '../lib/guest-lead-verification.mjs';

function makeMockDb() {
  const leads = new Map();
  const attempts = new Map();
  const matchFilter = (doc, filter) => {
    for (const [k, v] of Object.entries(filter || {})) {
      if (k === '$or') {
        if (!v.some((clause) => matchFilter(doc, clause))) return false;
        continue;
      }
      const parts = k.split('.');
      let cur = doc;
      for (const p of parts) cur = cur == null ? undefined : cur[p];
      if (v && typeof v === 'object' && !(v instanceof Date)) {
        if ('$gt' in v && !(cur > v.$gt)) return false;
        if ('$lt' in v && !(cur < v.$lt)) return false;
        if ('$exists' in v && (cur !== undefined) !== v.$exists) return false;
      } else if (cur !== v) {
        return false;
      }
    }
    return true;
  };
  const applyUpdate = (doc, update) => {
    for (const [k, v] of Object.entries(update.$set || {})) {
      const parts = k.split('.');
      let cur = doc;
      for (let i = 0; i < parts.length - 1; i++) {
        cur[parts[i]] ??= {};
        cur = cur[parts[i]];
      }
      cur[parts.at(-1)] = v;
    }
    for (const [k, v] of Object.entries(update.$inc || {})) {
      const parts = k.split('.');
      let cur = doc;
      for (let i = 0; i < parts.length - 1; i++) {
        cur[parts[i]] ??= {};
        cur = cur[parts[i]];
      }
      cur[parts.at(-1)] = (cur[parts.at(-1)] || 0) + v;
    }
    for (const k of Object.keys(update.$unset || {})) {
      const parts = k.split('.');
      let cur = doc;
      for (let i = 0; i < parts.length - 1; i++) cur = cur?.[parts[i]];
      if (cur) delete cur[parts.at(-1)];
    }
  };
  return {
    leads,
    collection(name) {
      if (name === 'login_attempts') {
        return {
          async insertOne(doc) {
            if (attempts.has(doc._id)) {
              const err = new Error('dup');
              err.code = 11000;
              throw err;
            }
            attempts.set(doc._id, structuredClone(doc));
            return { insertedId: doc._id };
          },
          async updateOne(filter, update) {
            const doc = attempts.get(filter._id);
            if (!doc || !matchFilter(doc, filter)) return { matchedCount: 0, modifiedCount: 0 };
            applyUpdate(doc, update);
            return { matchedCount: 1, modifiedCount: 1 };
          },
        };
      }
      if (name === 'leads') {
        return {
          async insertOne(doc) {
            leads.set(doc.id, structuredClone(doc));
            return { insertedId: doc._id };
          },
          find(filter) {
            const rows = [...leads.values()].filter((d) => matchFilter(d, filter));
            return { limit: (n) => ({ toArray: async () => rows.slice(0, n) }) };
          },
          async updateOne(filter, update) {
            for (const doc of leads.values()) {
              if (matchFilter(doc, filter)) {
                applyUpdate(doc, update);
                return { matchedCount: 1, modifiedCount: 1 };
              }
            }
            return { matchedCount: 0, modifiedCount: 0 };
          },
        };
      }
      throw new Error(`Unexpected collection ${name}`);
    },
  };
}

const SECRET = 'staging-guest-test-secret-must-be-at-least-32-chars';
const stagingEnv = {
  APP_ENV: 'staging',
  NODE_ENV: 'development',
  APP_ORIGIN: 'http://127.0.0.1:5000',
  GUEST_LEAD_STAGING_TEST_BOUNDARY: 'isolated-sink',
  GUEST_LEAD_VERIFICATION_SECRET: SECRET,
};

test('staging test boundary stays fail-closed in production or when live providers exist', () => {
  assert.equal(guestVerificationEnabled(stagingEnv), false);
  assert.equal(stagingGuestTestEnabled(stagingEnv), true);
  assert.equal(stagingGuestTestEnabled({ ...stagingEnv, APP_ENV: 'production' }), false);
  assert.equal(stagingGuestTestEnabled({ ...stagingEnv, NODE_ENV: 'production' }), false);
  assert.equal(stagingGuestTestEnabled({ ...stagingEnv, RESEND_API_KEY: 're_live' }), false);
  assert.equal(stagingGuestTestEnabled({ ...stagingEnv, TWILIO_ACCOUNT_SID: 'AC123' }), false);
  assert.equal(stagingGuestTestEnabled({ ...stagingEnv, APP_ORIGIN: 'https://evil.example' }), false);
  assert.equal(stagingGuestTestEnabled({ ...stagingEnv, GUEST_LEAD_STAGING_TEST_BOUNDARY: '' }), false);
});

test('guest verification enforces isolated sink delivery, binding, expiration, attempt limit, and one-time consumption', async () => {
  const D = makeMockDb();
  const now = new Date('2026-12-08T22:30:00.000Z');
  const lead = {
    _id: 'lead-obj-1',
    id: randomUUID(),
    email: 'guest-ok@staging.invalid',
    clientId: null,
    status: 'pending_verification',
    consent: true,
  };
  const challenge = await issueGuestChallenge(D, lead, stagingEnv, now);
  assert.ok(challenge?.token);
  // Rate limit blocks immediate duplicate challenge for same recipient
  assert.equal(await issueGuestChallenge(D, { ...lead, id: randomUUID() }, stagingEnv, now), null);

  await D.collection('leads').insertOne({ ...lead, guestVerification: challenge.record });
  const sink = [];
  const delivered = await sendGuestChallenge(
    D,
    lead,
    challenge,
    async (msg) => {
      sink.push(msg);
      return { status: 'staging_sink', mock: true, msgId: `staging-sink:${lead.id}` };
    },
    stagingEnv
  );
  assert.equal(delivered, true);
  assert.equal(sink.length, 1);
  assert.equal(sink[0].stagingTest, true);

  // Expired check fails closed
  const expired = await verifyGuestLead(D, lead.id, challenge.token, async () => [], stagingEnv, new Date(+now + 1800001));
  assert.equal(expired, false);

  // Wrong lead ID fails closed
  assert.equal(await verifyGuestLead(D, randomUUID(), challenge.token, async () => [], stagingEnv, now), false);

  // Valid token publishes lead once and unsets hash
  const verified = await verifyGuestLead(D, lead.id, challenge.token, async () => ['pro-1'], stagingEnv, now);
  assert.equal(verified, true);
  const stored = D.leads.get(lead.id);
  assert.equal(stored.status, 'active');
  assert.equal(stored.verifiedEmail, true);
  assert.equal(stored.guestVerification.hash, undefined);
  assert.equal(verifiedGuestEmail(stored), true);

  // Replay fails closed
  assert.equal(await verifyGuestLead(D, lead.id, challenge.token, async () => [], stagingEnv, now), false);
});

test('guest verification locks out challenge after MAX_GUEST_VERIFY_ATTEMPTS failed attempts', async () => {
  const D = makeMockDb();
  const now = new Date('2026-12-08T22:30:00.000Z');
  const lead = {
    _id: 'lead-obj-2',
    id: randomUUID(),
    email: 'guest-lock@staging.invalid',
    clientId: null,
    status: 'pending_verification',
    consent: true,
  };
  const challenge = await issueGuestChallenge(D, lead, stagingEnv, now);
  await D.collection('leads').insertOne({ ...lead, guestVerification: challenge.record });
  await sendGuestChallenge(
    D,
    lead,
    challenge,
    async () => ({ status: 'staging_sink', mock: true, msgId: `staging-sink:${lead.id}` }),
    stagingEnv
  );

  const wrongToken = 'A'.repeat(43);
  for (let i = 0; i < MAX_GUEST_VERIFY_ATTEMPTS; i++) {
    assert.equal(await verifyGuestLead(D, lead.id, wrongToken, async () => [], stagingEnv, now), false);
  }
  const locked = D.leads.get(lead.id);
  assert.equal(locked.guestVerification.state, 'locked');
  assert.equal(locked.guestVerification.attempts, MAX_GUEST_VERIFY_ATTEMPTS);
  assert.equal(locked.guestVerification.hash, undefined);

  // Even the original valid token is now rejected permanently
  assert.equal(await verifyGuestLead(D, lead.id, challenge.token, async () => [], stagingEnv, now), false);
});

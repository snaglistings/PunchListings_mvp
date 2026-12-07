import {professionalVerification} from './account-verification.mjs';
import { assertRuntime } from './build-safety.mjs';
import { NextResponse } from 'next/server';
import { getDb } from '@/lib/mongodb';
import { seedDatabase } from '@/lib/seed';

// Single-process guard against concurrent seed (Next.js dev server can
// fire many parallel API requests on cold start; without this the seed
// would race and insert duplicate industries/skills).
const seedSlot = Symbol.for('punchlistings.demoInitialization');

export async function db() {
  assertRuntime('Database initialization');
  const d = await getDb();
  if(['staging','production'].includes(process.env.APP_ENV))return d;
  const count = await d.collection('settings').countDocuments();
  if (globalThis[seedSlot]) await globalThis[seedSlot];
  else if (count === 0) {
    globalThis[seedSlot] = seedDatabase(d).finally(() => { delete globalThis[seedSlot]; });
    await globalThis[seedSlot];
  }
  return d;
}

export function json(data, status = 200) {
  return NextResponse.json(data, { status });
}

export function stripPwd(u) {
  if (!u) return u;
  const { password, _id, approvalEmailIntent,approvalEmailPending,approvalEmailNextAt,welcomeEmailIntent,welcomeEmailPending,welcomeEmailNextAt,securityEmailIntent,securityEmailPending,securityEmailNextAt,lowCreditEmailState,communicationEmailIntent,communicationEmailRecordedAt,communicationEmailNextAt,communicationEmailError,lifecycleEmailIntent,lifecycleEmailPending,lifecycleEmailRecordedRevision,lifecycleEmailNextAt,lifecycleEmailError,quoteEmailIntent,quoteEmailRecordedAt,quoteEmailNextAt,quoteEmailError,guestVerification,publicationEvidence,photoEmailEvents,photoEmailPending,photoEmailRevision,photoEmailRecordedAt,photoEmailNextAt,leadEmailRecipients,leadEmailIntentVersion,leadEmailRecordedAt,leadEmailNextAt,leadEmailError, leadPurchaseGrants, leadPurchaseSlots, leadPurchaseVersion, leadPurchaseHeldCount, paymentGrants, couponGrants, refundGrants, referralGrants, adminAdjustmentGrants, reversalSettlements, boostAccountingPending, ...rest } = u;
  return rest;
}

export function quoteTotals(q) {
  const subtotal = (q.lineItems || []).reduce((s, li) => s + Number(li.qty || 0) * Number(li.unitPrice || 0), 0);
  const markupAmt = subtotal * (Number(q.markup || 0) / 100);
  const taxBase = subtotal + markupAmt;
  const taxAmt = taxBase * (Number(q.tax || 0) / 100);
  const total = taxBase + taxAmt;
  return { subtotal: round2(subtotal), markupAmt: round2(markupAmt), taxAmt: round2(taxAmt), total: round2(total) };
}

export function round2(n) { return Math.round(n * 100) / 100; }

// Haversine distance between two {lat, lng} points — returns miles
export function milesBetween(a, b) {
  if (!a || !b || a.lat == null || a.lng == null || b.lat == null || b.lng == null) return Infinity;
  const toRad = (d) => (d * Math.PI) / 180;
  const R = 3958.8; // Earth radius in miles
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function homeProScore(pro) {
  pro=professionalVerification(pro);
  const ratingScore = ((pro.rating || 0) / 5) * 40;
  const verificationScore = (pro.verifiedPhone ? 15 : 0) + (pro.verifiedEmail ? 5 : 0);
  const completenessScore = ((pro.completeness || 0) / 100) * 20;
  const responseScore = (pro.responseHours || 24) <= 2 ? 20 : (pro.responseHours || 24) <= 4 ? 15 : (pro.responseHours || 24) <= 8 ? 10 : 5;
  const hiresScore = Math.min((pro.hireCount || 0) / 50, 1) * 5;
  return Math.min(100, Math.round(ratingScore + verificationScore + completenessScore + responseScore + hiresScore));
}

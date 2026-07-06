/**
 * Admin coupons — CRUD + redeem.
 *
 *   GET  /api/admin/coupons[?activeOnly=1]   (admin)
 *   POST /api/admin/coupons                  (admin) — create
 *     body: { code, percentOff?, amountOff?, maxUses?, expiresAt?, appliesTo? }
 *   DELETE /api/admin/coupons?code=<code>     (admin)
 *
 *   GET  /api/admin/coupons?code=<code>&validate=1   (public — validate at checkout)
 *     → { valid, code, percentOff?, amountOff?, error? }
 *
 * Redemption is handled by `/api/credits/purchase` (see patch). We just
 * provide the source of truth + a validator here.
 *
 * Audit: writes to `audit_logs` on create/delete.
 */

import { db, json } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';
import { logAudit, ipFromReq } from '@/lib/audit';
import { getUserFromRequest } from '@/lib/jwt';

async function requireAdmin(req, D) {
  // Primary: JWT cookie / Bearer token
  const user = await getUserFromRequest(req, D);
  if (user?.role === 'admin') return user;
  // Fallback: x-actor-id header (DB-verified, no JWT)
  const actorId = req.headers.get('x-actor-id') || '';
  if (!actorId) return null;
  const u = await D.collection('users').findOne({ id: actorId });
  if (!u || u.role !== 'admin') return null;
  return u;
}

export async function GET(req) {
  try {
    const D = await db();
    const { searchParams } = new URL(req.url);
    const code = (searchParams.get('code') || '').trim().toUpperCase();
    const validate = searchParams.get('validate') === '1';
    const activeOnly = searchParams.get('activeOnly') === '1';

    // Public validation path — does NOT require admin
    if (code && validate) {
      const c = await D.collection('coupons').findOne({ code });
      if (!c) return json({ valid: false, error: 'Invalid code' });
      if (c.disabled) return json({ valid: false, error: 'Coupon disabled' });
      if (c.expiresAt && new Date(c.expiresAt).getTime() < Date.now()) return json({ valid: false, error: 'Coupon expired' });
      if (c.maxUses && c.timesUsed >= c.maxUses) return json({ valid: false, error: 'Coupon exhausted' });
      return json({
        valid: true,
        code: c.code,
        percentOff: c.percentOff || 0,
        amountOff:  c.amountOff  || 0,
        appliesTo:  c.appliesTo  || 'credits',
      });
    }

    // Admin listing
    const admin = await requireAdmin(req, D);
    if (!admin) return json({ error: 'admin only' }, 403);
    const filter = activeOnly
      ? { $and: [{ $or: [{ disabled: { $exists: false } }, { disabled: false }] },
                 { $or: [{ expiresAt: null }, { expiresAt: { $exists: false } }, { expiresAt: { $gte: new Date() } }] }] }
      : {};
    const docs = await D.collection('coupons').find(filter).sort({ createdAt: -1 }).toArray();
    return json(docs.map(({ _id, ...d }) => d));
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

export async function POST(req) {
  try {
    const D = await db();
    const admin = await requireAdmin(req, D);
    if (!admin) return json({ error: 'admin only' }, 403);

    const body = await req.json();
    const code = (body.code || '').trim().toUpperCase();
    if (!code || !/^[A-Z0-9_-]{3,32}$/.test(code)) return json({ error: 'Invalid code format (A-Z, 0-9, _, -; 3-32 chars)' }, 400);

    const percentOff = Math.max(0, Math.min(100, Number(body.percentOff) || 0));
    const amountOff  = Math.max(0, Number(body.amountOff) || 0);
    if (!percentOff && !amountOff) return json({ error: 'Provide percentOff or amountOff' }, 400);

    const doc = {
      id:           uuidv4(),
      code,
      percentOff,
      amountOff,
      maxUses:      Math.max(0, Number(body.maxUses) || 0),    // 0 = unlimited
      timesUsed:    0,
      expiresAt:    body.expiresAt ? new Date(body.expiresAt) : null,
      appliesTo:    body.appliesTo || 'credits',                // 'credits' | 'all'
      disabled:     false,
      createdBy:    admin.id,
      createdAt:    new Date(),
    };
    try {
      await D.collection('coupons').insertOne(doc);
    } catch (e) {
      if (e.code === 11000) return json({ error: 'Code already exists' }, 409);
      throw e;
    }
    await logAudit(D, {
      actorId: admin.id, actorRole: 'admin',
      action: 'coupon.create',
      target: { type: 'coupon', id: doc.id, code },
      after: { percentOff, amountOff, maxUses: doc.maxUses, expiresAt: doc.expiresAt },
      ip: ipFromReq(req), ua: req.headers.get('user-agent') || '',
    });
    const { _id, ...clean } = doc;
    return json(clean);
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

export async function DELETE(req) {
  try {
    const D = await db();
    const admin = await requireAdmin(req, D);
    if (!admin) return json({ error: 'admin only' }, 403);
    const { searchParams } = new URL(req.url);
    const code = (searchParams.get('code') || '').trim().toUpperCase();
    if (!code) return json({ error: 'code required' }, 400);
    const before = await D.collection('coupons').findOne({ code });
    if (!before) return json({ error: 'not found' }, 404);
    await D.collection('coupons').deleteOne({ code });
    await logAudit(D, {
      actorId: admin.id, actorRole: 'admin',
      action: 'coupon.delete',
      target: { type: 'coupon', id: before.id, code },
      before: { percentOff: before.percentOff, amountOff: before.amountOff, timesUsed: before.timesUsed },
      ip: ipFromReq(req), ua: req.headers.get('user-agent') || '',
    });
    return json({ ok: true });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

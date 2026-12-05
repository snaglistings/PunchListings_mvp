import {getUserFromRequest} from '@/lib/jwt';
import {redeemReferral,ReferralError} from '@/lib/referral-ledger.mjs';
import {ownsPro} from '@/lib/core-integrity.mjs';
/**
 * Referral program for pros.
 *
 *   GET  /api/credits/referral?proId=<id>
 *     → { code, referredCount, creditsEarned, history: [{ proId, name, credits, at }] }
 *     Lazily generates and stores a unique `referralCode` on the pro if missing.
 *
 *   POST /api/credits/referral
 *     body: { code: 'PRO-A8F2', newProId: 'uuid' }
 *     → Records that `newProId` was referred by the owner of `code`,
 *       grants REFERRER_BONUS credits to the referrer + REFEREE_BONUS to the new pro,
 *       writes credits_transactions for both, and a notification to the referrer.
 *     Idempotent — refuses to apply twice for the same `newProId`.
 *
 * Tunables:
 *   REFERRER_BONUS = 10 credits (~$15 in lead reveals — 2 leads)
 *   REFEREE_BONUS  = 20 credits (1 free month of grants)
 */
import { db, json } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';

const DEFAULT_REFERRER_BONUS = 10;
const DEFAULT_REFEREE_BONUS  = 20;

async function getBonuses(D) {
  const s = await D.collection('settings').findOne(
    { id: 'global' },
    { projection: { _id: 0, referrerBonus: 1, refereeBonus: 1 } }
  );
  const referrer = Number(s?.referrerBonus);
  const referee  = Number(s?.refereeBonus);
  return {
    referrerBonus: Number.isFinite(referrer) && referrer >= 0 ? referrer : DEFAULT_REFERRER_BONUS,
    refereeBonus:  Number.isFinite(referee)  && referee  >= 0 ? referee  : DEFAULT_REFEREE_BONUS,
  };
}

/** Generate a short, human-friendly referral code unique in pro_profiles. */
async function generateUniqueCode(D) {
  const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O/1/I/L confusion
  for (let attempt = 0; attempt < 10; attempt++) {
    let suffix = '';
    for (let i = 0; i < 5; i++) suffix += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
    const code = `PRO-${suffix}`;
    const collision = await D.collection('pro_profiles').findOne({ referralCode: code });
    if (!collision) return code;
  }
  // Extremely unlikely fallback
  return `PRO-${Date.now().toString(36).toUpperCase().slice(-6)}`;
}

async function ensureCode(D, pro) {
  if (pro.referralCode) return pro.referralCode;
  const code = await generateUniqueCode(D);
  const identity = { _id: pro._id, id: pro.id, userId: pro.userId };
  const profiles = D.collection('pro_profiles');
  const result = await profiles.updateOne(
    { ...identity, referralCode: { $in: [null, ''] } },
    { $set: { referralCode: code } }
  );
  if (result.matchedCount) return code;
  const current = await profiles.findOne(identity, { projection: { referralCode: 1 } });
  return current?.referralCode || null;
}

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const proId = searchParams.get('proId');
    if (!proId) return json({ error: 'proId required' }, 400);

    const D = await db();
    const pro = await D.collection('pro_profiles').findOne({ id: proId });
    if (!ownsPro(await getUserFromRequest(req,D),pro)) return json({ error: 'not found' }, 404);

    const duplicate = await D.collection('pro_profiles').findOne(
      { id: pro.id, _id: { $ne: pro._id } }, { projection: { _id: 1 } }
    );
    if (duplicate) return json({ error: 'not found' }, 404);
    const code = await ensureCode(D, pro);
    if (!code) return json({ error: 'Referral code unavailable' }, 409);
    const { referrerBonus, refereeBonus } = await getBonuses(D);

    // Aggregate referral history (everyone who signed up with this pro's code)
    const referred = await D.collection('pro_profiles')
      .find({ referredBy: pro.id })
      .project({ _id: 0, id: 1, businessName: 1, ownerName: 1, createdAt: 1 })
      .sort({ createdAt: -1 })
      .toArray();

    const txns = await D.collection('credits_transactions')
      .find({ proId: pro.id, type: 'referral_bonus' })
      .toArray();
    const creditsEarned = txns.reduce((s, t) => s + (t.amount || 0), 0);

    return json({
      code,
      shareUrl: `/signup?role=pro&ref=${encodeURIComponent(code)}`,
      referredCount: referred.length,
      creditsEarned,
      referrerBonus,
      refereeBonus,
      hasRedeemed: !!pro.referredBy,
      history: referred.map((r) => ({
        proId: r.id,
        name:  r.businessName || r.ownerName || 'New pro',
        at:    r.createdAt,
      })),
    });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

export async function POST(req){
 try{
 const D=await db(),actor=await getUserFromRequest(req,D);
 if(!actor||actor.role!=='pro')return json({error:'forbidden'},403);
 const body=await req.json().catch(()=>null);
 if(!body)return json({error:'invalid request'},400);
 return json(await redeemReferral(D,actor,body.newProId,body.code));
 }catch(e){return json({error:e instanceof ReferralError?e.message:'Referral pending reconciliation; retry the same code'},e instanceof ReferralError?e.status:503);}
}

import {loadCatalog,legacyQualifications,qualificationProjection,validateQualifications,validateMatch,validateFilters,CatalogError} from '@/lib/trade-catalog.mjs';
import {professionalVerification} from '@/lib/account-verification.mjs';
import {getUserFromRequest as actorFrom} from '@/lib/jwt';
import {isAdmin,ownedProfile,uniqueProfile,exactProfileFilter,ownsJob,publicJob,publicLead,canSeeLead,profilePatch,publicProfile,privateProfile} from '@/lib/core-integrity.mjs';
import { db, json, stripPwd, homeProScore } from '@/lib/api-helpers';

export async function GET(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    // Support lookup by profile id OR user id (wallet page passes user.id)
    const pro = await uniqueProfile(D,id);
    if (!pro) return json({ error: 'not found' }, 404);

    const [reviews, appointments, industry, skills] = await Promise.all([
      D.collection('reviews').find({ proId: pro.id }).sort({ createdAt: -1 }).toArray(),
      D.collection('appointments').find({ proId: pro.id }).toArray(),
      // industry — null when pro has no industryId yet (backward compat)
      pro.industryId
        ? D.collection('industries').findOne({ id: pro.industryId }).then((c) => c ? (({ _id, ...r }) => r)(c) : null)
        : Promise.resolve(null),
      // skills — empty array when pro has no skillIds yet
      pro.skillIds?.length
        ? D.collection('skills').find({ id: { $in: pro.skillIds } }).toArray().then((rows) => rows.map(({ _id, ...s }) => s))
        : Promise.resolve([]),
    ]);

    const actor=await actorFrom(req,D);
    const owner=actor?.role==='pro'&&actor.id===pro.userId;
    const catalog=await loadCatalog(D);
    const q=pro.taxonomyVersion===1?{qualifications:pro.qualifications??[],issues:[]}:legacyQualifications(pro,catalog,await D.collection('pro_skills').find({proId:pro.id}).toArray());
    return json({
      qualifications:q.qualifications,
      ...(owner?{legacyMatchingReview:pro.taxonomyVersion!==1,qualificationReviewIssues:q.issues}:{}),
      ...(actor?.role==='pro'&&actor.id===pro.userId?privateProfile(professionalVerification(pro)):publicProfile(pro)),
      industry,
      skills,
      reviews: reviews.map(r=>({id:r.id,rating:r.rating,comment:r.comment,authorName:r.authorName,createdAt:r.createdAt,source:r.source})),
      homeProScore: homeProScore(pro),
      appointmentCount: appointments.length,
    });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

export async function PUT(req, { params }) {
  try {
    const { id } = await params;
    const body = await req.json();
    const D = await db();
    const owner=await ownedProfile(D,await actorFrom(req,D),id);
    if(!owner)return json({error:'forbidden'},403);
    if(!body||typeof body!=='object'||Array.isArray(body))return json({error:'Invalid profile update'},400);
    const update = { ...profilePatch(body), updatedAt: new Date() };
    let canonical=false;
    if(owner.taxonomyVersion===1&&['services','serviceIds','skillIds','industryId'].some(k=>Object.hasOwn(body,k)))return json({error:'Use canonical Trades & Skills editor'},409);
    if(Object.hasOwn(body,'qualifications')||Object.hasOwn(body,'leadFilters')||Object.hasOwn(body,'autoMatch')){
      canonical=true;const c=await loadCatalog(D);
      delete update.autoMatch;delete update.services;
      let q=owner.qualifications;
      if(Object.hasOwn(body,'qualifications')){
        if(owner.taxonomyVersion!==1){
          const joins=await D.collection('pro_skills').find({proId:owner.id}).toArray();
          const legacy=legacyQualifications(owner,c,joins);
          if(legacy.issues.length)return json({error:'Historical qualifications require review'},409);
          update.taxonomyLegacy={services:owner.services??null,serviceIds:owner.serviceIds??null,skillIds:owner.skillIds??null,industryId:owner.industryId??null,autoMatch:owner.autoMatch??null,joinSkillIds:joins.map(j=>j.skillId)};
        }
        q=validateQualifications(body.qualifications,c);
        if(!q.length)return json({error:'Select at least one Trade'},422);
        if((owner.autoMatch?.selections??[]).some(s=>!q.some(x=>x.tradeId===s.tradeId&&s.skillIds.every(k=>x.skillIds.includes(k)))))return json({error:'Remove affected automatic matching selections first'},409);
        Object.assign(update,qualificationProjection(q,c),{qualifications:q,taxonomyVersion:1});
        if(owner.taxonomyVersion!==1)update.autoMatch={...(owner.autoMatch??{}),enabled:false,selections:[]};
      }
      if(Object.hasOwn(body,'autoMatch')){
        if(owner.taxonomyVersion!==1&&!update.qualifications)return json({error:'Confirm Trades & Skills first'},409);
        const am=validateMatch(body.autoMatch,validateQualifications(q,c),c);
        update.autoMatch={...(owner.autoMatch??{}),...am};
      }
      if(Object.hasOwn(body,'leadFilters'))update.leadFilters=validateFilters(body.leadFilters,c);
    }
    delete update._id; delete update.id; delete update.userId;

    // sameAsHomeAddress: mirror home → business address when true
    if (update.sameAsHomeAddress) {
      update.businessStreet  = update.street  ?? update.businessStreet  ?? '';
      update.businessCity    = update.city    ?? update.businessCity    ?? '';
      update.businessState   = update.state   ?? update.businessState   ?? '';
      update.businessZipcode = update.zipcode ?? update.businessZipcode ?? '';
    }

    // Ensure credential arrays stay arrays
    for (const key of ['proInsurances', 'proLicenses', 'proCertificates']) {
      if (update[key] !== undefined && !Array.isArray(update[key])) update[key] = [];
    }

    // Derive ownerName from firstName/lastName if provided
    if ((update.firstName || update.lastName) && !update.ownerName) {
      update.ownerName = `${update.firstName || ''} ${update.lastName || ''}`.trim();
    }

    const exact=exactProfileFilter(owner);
    const guard=canonical?{...exact,taxonomyVersion:owner.taxonomyVersion??{$exists:false},qualifications:owner.qualifications??{$exists:false},autoMatch:owner.autoMatch??{$exists:false},updatedAt:owner.updatedAt??{$exists:false}}:exact;
    const saved=await D.collection('pro_profiles').updateOne(guard, { $set: update });
    if(saved.matchedCount!==1)return json({error:'Profile changed; reload and retry'},409);
    const pro=await D.collection('pro_profiles').findOne(exact);
    if(!pro)return json({error:'Profile changed; reload and retry'},409);
    return json({ ok: true, pro: { ...privateProfile(professionalVerification(pro)), homeProScore: homeProScore(pro) } });
  } catch (err) {
    return json({ error: err instanceof CatalogError?err.message:'Profile update unavailable' },err instanceof CatalogError?422:503);
  }
}

/**
 * PATCH /api/pros/:id
 * Partial update for industry and/or skills only.
 * Accepts: { industryId?: string|null, skillIds?: string[] }
 * Updates both the denormalised array on pro_profiles and the pro_skills join collection.
 */
export async function PATCH(req, { params }) {
  try {
    const { id } = await params;
    const body = await req.json();
    const D = await db();

    const actor=await actorFrom(req,D);
    const pro=await ownedProfile(D,actor,id);
    if(!pro||pro.id!==id)return json({error:'forbidden'},403);
    if(pro.taxonomyVersion===1)return json({error:'Use canonical Trades & Skills editor'},409);
    if(!body||typeof body!=='object'||Array.isArray(body))return json({error:'Invalid profile update'},400);
    const patch = {};

    // ── industryId ───────────────────────────────────────────────────────
    if ('industryId' in body) {
      if (body.industryId === null) {
        patch.industryId = null;
      } else {
        if(typeof body.industryId!=='string'||!body.industryId.trim())return json({error:'Invalid industry'},422);
        const cat = await D.collection('industries').findOne({ id: body.industryId });
        if (!cat) return json({ error: `industry '${body.industryId}' not found` }, 422);
        patch.industryId = cat.id;
      }
    }

    // ── skillIds ─────────────────────────────────────────────────────────
    if ('skillIds' in body) {
      if (!Array.isArray(body.skillIds)||body.skillIds.length>100||new Set(body.skillIds).size!==body.skillIds.length||body.skillIds.some(s=>typeof s!=='string'||!s.trim()||s.length>255)) return json({ error: 'Invalid skill identifiers' }, 422);

      // Validate all IDs exist
      if (body.skillIds.length) {
        const found = await D.collection('skills').find({ id: { $in: body.skillIds } }).toArray();
        if (found.length !== body.skillIds.length) {
          const missing = body.skillIds.filter((sid) => !found.find((s) => s.id === sid));
          return json({ error: `unknown skill id(s): ${missing.join(', ')}` }, 422);
        }
      }

      patch.skillIds = body.skillIds;


    }

    if (!Object.keys(patch).length) return json({ error: 'no valid fields to update (accepted: industryId, skillIds)' }, 422);

    patch.updatedAt = new Date();
    const exact=exactProfileFilter(pro);
    // No standalone fallback: either the profile, original join journal and
    // replacement joins commit together, or the transaction rolls back.
    try{
      const {withGoogleRegistrationTransaction}=await import('@/lib/mongodb');
      const {writeLegacyQualifications}=await import('@/lib/legacy-skill-write.mjs');
      await withGoogleRegistrationTransaction(D,session=>writeLegacyQualifications(D,session,pro,patch));
    }catch{return json({error:'Legacy qualification change requires transactional reconciliation; use canonical editor or reload'},409);}
    const updated=await D.collection('pro_profiles').findOne(exact);
    if(!updated)return json({error:'Profile changed; reload and retry'},409);
    const [industry, skills] = await Promise.all([
      updated.industryId
        ? D.collection('industries').findOne({ id: updated.industryId }).then((c) => c ? (({ _id, ...r }) => r)(c) : null)
        : Promise.resolve(null),
      updated.skillIds?.length
        ? D.collection('skills').find({ id: { $in: updated.skillIds } }).toArray().then((rows) => rows.map(({ _id, ...s }) => s))
        : Promise.resolve([]),
    ]);

    return json({
      ok: true,
      pro: { ...privateProfile(professionalVerification(updated)), industry, skills, homeProScore: homeProScore(updated) },
    });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

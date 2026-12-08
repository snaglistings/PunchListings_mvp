import {guestVerificationEnabled,issueGuestChallenge,sendGuestChallenge,validLeadContact} from '@/lib/guest-lead-verification.mjs';
import {snapshotLeadRecipients} from '@/lib/lead-email.mjs';
import {loadCatalog,classifyLead,matchesExplicit,CatalogError,validCost} from '@/lib/trade-catalog.mjs';
import {purchaseLead,safeLead,leadCap} from '@/lib/lead-purchase-ledger.mjs';
import {getUserFromRequest as actorFrom} from '@/lib/jwt';
import {isAdmin,ownedProfile,ownsJob,publicLead,canSeeLead} from '@/lib/core-integrity.mjs';
import { db, json, stripPwd, milesBetween } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';
import { ZIPS, ATLANTA_CENTER } from '@/lib/zips';
import { sendLeadNotificationSms } from '@/lib/sms';
import { publishLeadEvent } from '@/lib/realtime';
import { getQueue } from '@/lib/queue';
import { bestEffortGeocode } from '@/lib/geocode';
import { computeServicePricing } from '@/lib/pricing';
import { sendEmail } from '@/lib/email';


const MAX_UNLOCKS = 5;

export async function GET(req) {
  try {
    const D = await db();
    const actor=await actorFrom(req,D);
    if(!actor||(!isAdmin(actor)&&!['client','pro'].includes(actor.role)))return json({error:'unauthorized'},401);
    const pro=actor.role==='pro'?await ownedProfile(D,actor,actor.id):null;
    if(actor.role==='pro'&&!pro)return json({error:'Professional profile unavailable'},403);
    const leads = await D.collection('leads').find(actor.role==='client'?{clientId:actor.id}:isAdmin(actor)?{}:{status:{$nin:['draft','pending_verification']}}).sort({ createdAt: -1 }).toArray();
    const services = await D.collection('services').find({}).toArray();
    const sMap = Object.fromEntries(services.map(({ _id, ...s }) => [s.id, s]));

    // Pull all lead_scores in a single roundtrip
    const ids = leads.map(l => l.id);
    const scoresArr = await D.collection('lead_scores').find({ leadId: { $in: ids } }).toArray();
    const scoreMap = Object.fromEntries(scoresArr.map(s => [s.leadId, s]));

    // Auto-score any lead missing a score (fire-and-forget via queue)
    const missing = leads.filter(l => !['draft','pending_verification'].includes(l.status)&&!scoreMap[l.id]).map(l => l.id);
    if (missing.length > 0) {
      const q = getQueue('lead:score');
      missing.forEach(id => { q.add({ leadId: id }).catch(() => {}); });
    }

    return json(leads.map(l => {
      const unlockCount = (l.revealedBy || []).length;
      const sc = scoreMap[l.id] || null;
      const maxBuyers = leadCap(sc);
      return {
        ...(canSeeLead(actor,l,pro)?safeLead(l):publicLead(l)),
        revealedBy:isAdmin(actor)||ownsJob(actor,l)?l.revealedBy:(pro&&l.revealedBy?.includes(pro.id)?[pro.id]:[]),
        service: sMap[l.serviceId] || null,
        unlockCount,
        maxUnlocks: maxBuyers,
        slotsLeft: Math.max(0, maxBuyers - unlockCount - (Number.isSafeInteger(l.leadPurchaseHeldCount)&&l.leadPurchaseHeldCount>=0?l.leadPurchaseHeldCount:0)),
        // Guarantee + scoring enrichment (denormalized for UI):
        leadType:        sc?.leadType    ?? l.leadType    ?? 'standard',
        isGuaranteed:    sc ? sc.leadType === 'guaranteed' : !!l.isGuaranteed,
        intentScore:     sc?.intentScore ?? l.intentScore ?? null,
        hps:             sc?.hps ?? null,
        leadQuality:     sc?.leadQuality ?? null,
        verifiedEmail:   sc?.emailVerified ?? l.verifiedEmail ?? false,
        verifiedPhone:   sc?.phoneVerified ?? l.verifiedPhone ?? false,
        // Risk-based pricing snapshot
        creditCost:      l.creditCost ?? sMap[l.serviceId]?.creditCost ?? 5,
        basePrice:       l.basePrice ?? sMap[l.serviceId]?.creditCost ?? 5,
        priceReason:     l.priceReason ?? null,
      };
    }));
  } catch (err) {
    return json({ error: 'Failed to load leads' }, 500);
  }
}

export async function POST(req) {
  try {
    const raw=await req.json();
    if(!raw||typeof raw!=='object'||Array.isArray(raw))return json({error:'Invalid lead'},400);
    const body={...raw};
    for(const [key,alias] of [['name','clientName'],['email','clientEmail'],['phone','clientPhone'],['zip','zipcode'],['details','description']]){
      if(raw[key]!=null&&raw[alias]!=null&&raw[key]!==raw[alias])return json({error:'Conflicting lead field '+key},422);
      body[key]=raw[key]??raw[alias];
    }
    if(!['name','email','phone','zip','details'].every(k=>typeof body[k]==='string'&&body[k].trim())||!/^\d{5}$/.test(body.zip))return json({error:'Complete contact and project details'},422);
    const D = await db();
    const actor=await actorFrom(req,D);
    if(actor&&actor.role!=='client'&&!isAdmin(actor))return json({error:'forbidden'},403);
    const admin=isAdmin(actor),guest=!actor;
    if(!validLeadContact(body))return json({error:'Complete valid contact, ZIP and project details'},422);
    if(guest&&(!guestVerificationEnabled()||body.consent!==true))return json({error:'Guest verification unavailable or consent missing'},503);
    if(!admin&&Object.hasOwn(body,'creditCost'))return json({error:'Administrator price required'},403);
    if(admin&&!validCost(body.creditCost))return json({error:'Select a positive whole-number lead price'},422);
    const catalog=await loadCatalog(D),classification=classifyLead(body,catalog),svc=catalog.trade(classification.tradeId),serviceSlug=svc.slug;
    if(admin&&body.clientId!=null&&(typeof body.clientId!=='string'||!body.clientId.trim()||body.clientId.length>255))return json({error:'Invalid customer account'},422);
    const homeowner=admin&&body.clientId?await D.collection('users').find({id:body.clientId}).limit(2).toArray():[];
    if(admin&&body.clientId&&(homeowner.length!==1||homeowner[0].role!=='client'||homeowner[0].email?.toLowerCase()!==String(body.email??'').toLowerCase()))return json({error:'Customer account does not match lead'},422);
    const clientId=admin?(homeowner[0]?.id??null):(actor?.id??null);

    const z = body.zip && ZIPS[body.zip] ? ZIPS[body.zip] : ATLANTA_CENTER;
    // Enhanced geocoding: try Nominatim first, fall back to ZIP table
    const geoAddress = body.address ? `${body.address}, ${body.zip}` : null;
    const geo = await bestEffortGeocode({ address: geoAddress, zip: body.zip });
    const leadId = uuidv4();
    const settings = await D.collection('settings').findOne({ id: 'global' });
    const baseCost = settings?.leadCost ?? 5;

    // Risk-based pricing snapshot at creation time
    const pricing = await computeServicePricing(D, serviceSlug, body.zip,classification.requiredSkillIds,admin?body.creditCost:null);
    const expiresAt = new Date(Date.now() + 15 * 24 * 60 * 60 * 1000);
    const lead = {
      id: leadId, name: body.name.trim(), email: body.email.trim().toLowerCase(), phone: body.phone.trim(),
      zip: body.zip, address: body.address || '',
      lat: geo.lat, lng: geo.lng,
      ...classification,
      details: body.details || '', budget: body.budget || '',
      preferredDate: body.preferredDate ? new Date(body.preferredDate) : null,
      consent: admin?false:!!body.consent,
      photos: Array.isArray(body.photos) ? body.photos.slice(0, 3) : [],
      status: admin?'draft':guest?'pending_verification':'active', revealedBy: [], assignedProId: null,
      autoMatched: false,
      // Risk-based pricing snapshot
      creditCost: pricing.adjustedCost,
      basePrice:  pricing.baseCost,
      priceReason: pricing.reason,
      pricing:{baseCreditCost:pricing.baseCost,finalCreditCost:pricing.adjustedCost,ruleId:pricing.ruleId,ruleRevision:pricing.ruleRevision,source:admin?'administrator-lead':pricing.reason},
      createdBy:actor?.id??null,
      // AI-ready smart matching fields (set by AI/enrichment pipeline later)
      intentScore: null,
      verifiedEmail: false,
      verifiedPhone: false,
      isExclusive: false,
      expiresAt,
      clientId,
      createdAt: new Date()
    };
    if(guest){
      const challenge=await issueGuestChallenge(D,lead);
      if(!challenge)return json({error:'Please wait before submitting another verification request'},429);
      await D.collection('leads').insertOne({...lead,guestVerification:challenge.record});
      const accepted=await sendGuestChallenge(D,lead,challenge,sendEmail);
      if(!accepted)return json({error:'Verification delivery unavailable; no lead has been published'},503);
      return json({ok:true,verificationRequired:true,lead:{id:lead.id,status:'pending_verification'}},202);
    }
    if(!admin){lead.leadEmailIntentVersion=1;lead.leadPublishedAt=new Date();lead.leadEmailRecipients=await snapshotLeadRecipients(D,lead);}
    await D.collection('leads').insertOne(lead);
    if(admin)return json({ok:true,lead:safeLead(lead)},201);

    // Trigger initial scoring asynchronously — sets leadType/intentScore/hps
    getQueue('lead:score').add({ leadId }).catch(() => {});

    let autoPro = null;

    const candidates=await D.collection('pro_profiles').find({'autoMatch.enabled':true,'qualifications.tradeId':classification.tradeId,taxonomyVersion:1}).toArray();
    const eligible=candidates.filter(p=>matchesExplicit(p,lead,pricing.adjustedCost)&&Number.isSafeInteger(p.credits)&&p.credits>=pricing.adjustedCost).map(pro=>({pro})).sort((a,b)=>(b.pro.rating||0)-(a.pro.rating||0));

    if(eligible.length>0){
      // Both manual and automatic purchases use the same durable accounting.
      try{
        const purchase=await purchaseLead(D,eligible[0].pro,leadId,'auto');
        if(purchase.status===200)autoPro=eligible[0].pro;
      }catch{console.warn('[lead] automatic purchase pending reconciliation');}
    }

    // ── Standard pool notifications (for non-auto-matched pros) ──────
    const poolQuery = {$or:[{'qualifications.tradeId':classification.tradeId},{taxonomyVersion:{$ne:1},services:serviceSlug}]};
    if (autoPro) poolQuery.id = { $ne: autoPro.id };
    const matchingPros = await D.collection('pro_profiles').find(poolQuery).limit(20).toArray();
    const notifDocs = matchingPros.map(p => ({
      id: uuidv4(), userId: p.userId, type: 'lead_new',
      title: 'New lead in your area',
      body: `A client needs ${serviceSlug || 'service'} near ${body.zip}`,
      link: '/pro/dashboard?tab=leads', read: false, createdAt: new Date()
    }));
    if (notifDocs.length > 0) await D.collection('notifications').insertMany(notifDocs);

    // Lead email is delivered only by the versioned transactional outbox.

    // ── Realtime fan-out + queued mock push to matched pros ──────────
    const pushQueue = getQueue('push:dispatch');
    if (autoPro) {
      publishLeadEvent({
        type: 'lead_assigned',
        proId: autoPro.id,
        lead: publicLead(await D.collection('leads').findOne({ id: leadId })),
        autoMatched: true,
      });
      await pushQueue.add({
        userId: autoPro.userId,
        title: 'Auto-matched lead!',
        body: `${body.name || 'Client'} · ${serviceSlug || 'service'} near ${body.zip}`,
        url: '/pro/dashboard?tab=leads',
      }).catch(() => {});
    }
    for (const p of matchingPros) {
      publishLeadEvent({
        type: 'lead_new',
        proId: p.id,
        lead: publicLead(await D.collection('leads').findOne({ id: leadId })),
      });
      pushQueue.add({
        userId: p.userId,
        title: 'New lead in your area',
        body: `A client needs ${serviceSlug || 'service'} near ${body.zip}`,
        url: '/pro/dashboard?tab=leads',
      }).catch(() => {});
    }

    // ── Mirror into jobs collection ──────────────────────────────────
    await D.collection('jobs').insertOne({
      id: uuidv4(),
      clientId:    actor?.id || null,
      clientName:  body.name || 'Anonymous',
      title:       svc ? svc.name : 'Home Service Job',
      description: body.details || '',
      skills:      serviceSlug ? [serviceSlug] : [],
      address:     body.address || '',
      zip:         body.zip || '',
      budget:      body.budget || '',
      timing:      body.timing || 'Flexible',
      status:      'open',
      assignedProId: null,
      leadId,
      createdAt:   new Date(),
    });

    const finalLead = await D.collection('leads').findOne({ id: leadId });
    return json({
      ok: true,
      lead: safeLead(finalLead),
      autoMatched: !!autoPro,
      autoMatchedPro: autoPro ? { id: autoPro.id, businessName: autoPro.businessName, rating: autoPro.rating } : null,
    });
  } catch (err) {
    return json({ error: err instanceof CatalogError?err.message:'Lead creation unavailable' },err instanceof CatalogError?422:503);
  }
}

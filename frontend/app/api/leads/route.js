import {getUserFromRequest as actorFrom} from '@/lib/jwt';
import {isAdmin,ownedProfile,ownsJob,publicLead,canSeeLead} from '@/lib/core-integrity.mjs';
import { db, json, stripPwd, milesBetween } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';
import { ZIPS, ATLANTA_CENTER } from '@/lib/zips';
import { sendLeadNotificationSms } from '@/lib/sms';
import { publishLeadEvent } from '@/lib/realtime';
import { getQueue } from '@/lib/queue';
import { bootQueueWorkers } from '@/lib/queue-bootstrap';
import { bootMigrations } from '@/lib/migrate-bootstrap';
import { bestEffortGeocode } from '@/lib/geocode';
import { computeServicePricing } from '@/lib/pricing';
import { sendEmail } from '@/lib/email';

bootQueueWorkers();
bootMigrations();

const MAX_UNLOCKS = 5;

export async function GET(req) {
  try {
    const D = await db();
    const actor=await actorFrom(req,D);
    if(!actor||(!isAdmin(actor)&&!['client','pro'].includes(actor.role)))return json({error:'unauthorized'},401);
    const pro=actor.role==='pro'?await D.collection('pro_profiles').findOne({userId:actor.id}):null;
    const leads = await D.collection('leads').find(actor.role==='client'?{clientId:actor.id}:{}).sort({ createdAt: -1 }).toArray();
    const services = await D.collection('services').find({}).toArray();
    const sMap = Object.fromEntries(services.map(({ _id, ...s }) => [s.id, s]));

    // Pull all lead_scores in a single roundtrip
    const ids = leads.map(l => l.id);
    const scoresArr = await D.collection('lead_scores').find({ leadId: { $in: ids } }).toArray();
    const scoreMap = Object.fromEntries(scoresArr.map(s => [s.leadId, s]));

    // Auto-score any lead missing a score (fire-and-forget via queue)
    const missing = leads.filter(l => !scoreMap[l.id]).map(l => l.id);
    if (missing.length > 0) {
      const q = getQueue('lead:score');
      missing.forEach(id => { q.add({ leadId: id }).catch(() => {}); });
    }

    return json(leads.map(l => {
      const unlockCount = (l.revealedBy || []).length;
      const sc = scoreMap[l.id] || null;
      const maxBuyers = sc?.maxBuyers ?? MAX_UNLOCKS;
      return {
        ...(canSeeLead(actor,l,pro)?stripPwd(l):publicLead(l)),
        revealedBy:isAdmin(actor)||ownsJob(actor,l)?l.revealedBy:(pro&&l.revealedBy?.includes(pro.id)?[pro.id]:[]),
        service: sMap[l.serviceId] || null,
        unlockCount,
        maxUnlocks: maxBuyers,
        slotsLeft: Math.max(0, maxBuyers - unlockCount),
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
    return json({ error: err.message }, 500);
  }
}

export async function POST(req) {
  try {
    const body = await req.json();
    const D = await db();
    const actor=await actorFrom(req,D);
    if(actor&&actor.role!=='client')return json({error:'forbidden'},403);
    const services = await D.collection('services').find({}).toArray();
    const svc = services.find(s => s.id === body.serviceId || s.slug === body.serviceSlug);
    const serviceSlug = body.serviceSlug || svc?.slug || null;

    const z = body.zip && ZIPS[body.zip] ? ZIPS[body.zip] : ATLANTA_CENTER;
    // Enhanced geocoding: try Nominatim first, fall back to ZIP table
    const geoAddress = body.address ? `${body.address}, ${body.zip}` : null;
    const geo = await bestEffortGeocode({ address: geoAddress, zip: body.zip });
    const leadId = uuidv4();
    const settings = await D.collection('settings').findOne({ id: 'global' });
    const baseCost = settings?.leadCost ?? 5;

    // Risk-based pricing snapshot at creation time
    const pricing = await computeServicePricing(D, serviceSlug, body.zip);
    const expiresAt = new Date(Date.now() + 15 * 24 * 60 * 60 * 1000);
    const lead = {
      id: leadId, name: body.name, email: body.email, phone: body.phone,
      zip: body.zip, address: body.address || '',
      lat: geo.lat, lng: geo.lng,
      serviceId: body.serviceId || null, serviceSlug,
      details: body.details || '', budget: body.budget || '',
      preferredDate: body.preferredDate ? new Date(body.preferredDate) : null,
      consent: !!body.consent,
      photos: Array.isArray(body.photos) ? body.photos.slice(0, 3) : [],
      status: 'active', revealedBy: [], assignedProId: null,
      autoMatched: false,
      // Risk-based pricing snapshot
      creditCost: pricing.adjustedCost,
      basePrice:  pricing.baseCost,
      priceReason: pricing.reason,
      // AI-ready smart matching fields (set by AI/enrichment pipeline later)
      intentScore: null,
      verifiedEmail: false,
      verifiedPhone: false,
      isExclusive: false,
      expiresAt,
      clientId: actor?.id || null,
      createdAt: new Date()
    };
    await D.collection('leads').insertOne(lead);

    // Trigger initial scoring asynchronously — sets leadType/intentScore/hps
    getQueue('lead:score').add({ leadId }).catch(() => {});

    let autoPro = null;

    const autoQuery = {
      'autoMatch.enabled': true,
      ...(serviceSlug ? { services: serviceSlug } : {}),
    };
    const candidates = await D.collection('pro_profiles').find(autoQuery).toArray();

    const eligible = candidates
      .map(p => ({
        pro: p,
        miles: milesBetween({ lat: p.lat, lng: p.lng }, { lat: lead.lat, lng: lead.lng }),
      }))
      .filter(({ pro, miles }) => {
        const am = pro.autoMatch || {};
        const radius = Number(am.radiusMiles || 0);
        const maxCost = Number(am.maxCreditCost || pricing.adjustedCost);
        // Match if the lead's service slug appears in the pro's auto-match
        // service list (or list is empty/absent → "match any service").
        const servicesList = Array.isArray(am.services) && am.services.length
          ? am.services
          : (Array.isArray(am.skills) ? am.skills : []); // legacy fallback (pre-migration)
        const servicesOk = servicesList.length === 0
          || (serviceSlug && servicesList.includes(serviceSlug));
        return radius > 0
          && miles <= radius
          && servicesOk
          && pricing.adjustedCost <= maxCost
          && (pro.credits || 0) >= pricing.adjustedCost;
      })
      .sort((a, b) => (b.pro.rating || 0) - (a.pro.rating || 0)); // highest-rated first

    if (eligible.length > 0) {
      autoPro = eligible[0].pro;
      const cost = pricing.adjustedCost;
      const bonus = Math.round(cost * 0.10 * 100) / 100; // 10% refund bonus

      // 1) Deduct full cost
      await D.collection('pro_profiles').updateOne({ id: autoPro.id }, { $inc: { credits: -cost } });
      // 2) Refund 10% as bonus
      await D.collection('pro_profiles').updateOne({ id: autoPro.id }, { $inc: { credits: bonus } });
      // 3) Mark lead revealed + assigned
      await D.collection('leads').updateOne(
        { id: leadId },
        { $addToSet: { revealedBy: autoPro.id }, $set: { status: 'revealed', assignedProId: autoPro.id, autoMatched: true } }
      );
      // 4) Transactions
      await D.collection('credits_transactions').insertMany([
        { id: uuidv4(), proId: autoPro.id, leadId, amount: -cost, type: 'auto_reveal', createdAt: new Date() },
        { id: uuidv4(), proId: autoPro.id, leadId, amount: bonus, type: 'auto_match_bonus', note: '10% auto-match refund', createdAt: new Date() },
      ]);
      // 5) Notify pro
      await D.collection('notifications').insertOne({
        id: uuidv4(), userId: autoPro.userId, type: 'lead_auto_matched',
        title: 'Auto-matched lead!',
        body: `${body.name || 'Client'} · ${serviceSlug || 'service'} near ${body.zip} · Contact unlocked (10% refund applied)`,
        link: '/pro/dashboard?tab=leads', read: false, createdAt: new Date()
      });
      // 6) Mock SMS
      const proUser = await D.collection('users').findOne({ id: autoPro.userId });
      if (proUser?.phone) {
        await sendLeadNotificationSms({
          phone: proUser.phone,
          proName: autoPro.ownerName || autoPro.businessName,
          serviceSlug: serviceSlug || 'home service',
          zip: body.zip || autoPro.zip,
        }).catch(() => {});
      }
    }

    // ── Standard pool notifications (for non-auto-matched pros) ──────
    const poolQuery = serviceSlug ? { services: serviceSlug } : {};
    if (autoPro) poolQuery.id = { $ne: autoPro.id };
    const matchingPros = await D.collection('pro_profiles').find(poolQuery).limit(20).toArray();
    const notifDocs = matchingPros.map(p => ({
      id: uuidv4(), userId: p.userId, type: 'lead_new',
      title: 'New lead in your area',
      body: `A client needs ${serviceSlug || 'service'} near ${body.zip}`,
      link: '/pro/dashboard?tab=leads', read: false, createdAt: new Date()
    }));
    if (notifDocs.length > 0) await D.collection('notifications').insertMany(notifDocs);

    // ── Email notifications to matched pros + client ─────────────────
    try {
      const allProUserIds = [...(autoPro ? [autoPro.userId] : []), ...matchingPros.map(p => p.userId)].filter(Boolean);
      const proUsers = allProUserIds.length
        ? await D.collection('users').find({ id: { $in: allProUserIds } }).toArray()
        : [];
      const userEmailMap = Object.fromEntries(proUsers.map(u => [u.id, u]));
      const svcLabel = svc?.name || serviceSlug || 'Home Service';
      const dashLink = `${process.env.NEXT_PUBLIC_BACKEND_URL || ''}/pro/dashboard?tab=leads`;

      if (autoPro) {
        const proUser = userEmailMap[autoPro.userId];
        if (proUser?.email) {
          await sendEmail({
            to: proUser.email,
            subject: `Auto-matched lead: ${svcLabel} near ${body.zip}`,
            html: `<div style="font-family:system-ui,sans-serif;max-width:520px;margin:0 auto">
              <h2 style="color:#1e3a8a">You've been auto-matched to a new lead!</h2>
              <p><strong>${body.name || 'A client'}</strong> needs <strong>${svcLabel}</strong> near <strong>ZIP ${body.zip}</strong>.</p>
              <table style="width:100%;border-collapse:collapse;margin:12px 0">
                <tr><td style="padding:4px 8px;color:#6b7280">Budget</td><td style="padding:4px 8px;font-weight:600">${body.budget || pricing.adjustedCost + ' credits'}</td></tr>
                <tr><td style="padding:4px 8px;color:#6b7280">Timing</td><td style="padding:4px 8px;font-weight:600">${body.timing || 'Flexible'}</td></tr>
                <tr><td style="padding:4px 8px;color:#6b7280">Details</td><td style="padding:4px 8px">${(body.details || '').slice(0, 200)}</td></tr>
              </table>
              <p>Contact info has been auto-revealed. Log in to respond now.</p>
              <a href="${dashLink}" style="display:inline-block;background:#1e3a8a;color:#fff;padding:10px 22px;border-radius:8px;text-decoration:none;font-weight:600;margin-top:8px">View Lead</a>
            </div>`,
          }).catch(() => {});
        }
      }

      for (const p of matchingPros) {
        const proUser = userEmailMap[p.userId];
        if (proUser?.email) {
          await sendEmail({
            to: proUser.email,
            subject: `New lead in your area: ${svcLabel} near ${body.zip}`,
            html: `<div style="font-family:system-ui,sans-serif;max-width:520px;margin:0 auto">
              <h2 style="color:#1e3a8a">New lead in your area</h2>
              <p>A client near <strong>ZIP ${body.zip}</strong> is looking for <strong>${svcLabel}</strong>.</p>
              <table style="width:100%;border-collapse:collapse;margin:12px 0">
                <tr><td style="padding:4px 8px;color:#6b7280">Budget</td><td style="padding:4px 8px;font-weight:600">${body.budget || 'Not specified'}</td></tr>
                <tr><td style="padding:4px 8px;color:#6b7280">Timing</td><td style="padding:4px 8px;font-weight:600">${body.timing || 'Flexible'}</td></tr>
              </table>
              <p>Reveal their contact info with <strong>${pricing.adjustedCost} credits</strong> to win this job.</p>
              <a href="${dashLink}" style="display:inline-block;background:#1e3a8a;color:#fff;padding:10px 22px;border-radius:8px;text-decoration:none;font-weight:600;margin-top:8px">View Lead</a>
            </div>`,
          }).catch(() => {});
        }
      }

      // Confirmation email to client
      if (body.email) {
        const proCount = matchingPros.length + (autoPro ? 1 : 0);
        await sendEmail({
          to: body.email,
          subject: `Your ${svcLabel} request has been submitted`,
          html: `<div style="font-family:system-ui,sans-serif;max-width:520px;margin:0 auto">
            <h2 style="color:#1e3a8a">Request submitted!</h2>
            <p>Hi ${body.name || 'there'},</p>
            <p>Your <strong>${svcLabel}</strong> request near ZIP <strong>${body.zip}</strong> has been submitted and ${proCount} matching pro${proCount !== 1 ? 's have' : ' has'} been notified.</p>
            <p>Expect them to reach out within a few hours via phone or email.</p>
            <p style="color:#6b7280;font-size:13px">This service is always free for clients. No commitment required.</p>
          </div>`,
        }).catch(() => {});
      }
    } catch (emailErr) {
      // Email errors are non-fatal — log and continue
      console.error('[leads POST] email notification error:', emailErr.message);
    }

    // ── Realtime fan-out + queued mock push to matched pros ──────────
    const pushQueue = getQueue('push:dispatch');
    if (autoPro) {
      publishLeadEvent({
        type: 'lead_assigned',
        proId: autoPro.id,
        lead: stripPwd(await D.collection('leads').findOne({ id: leadId })),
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
      status:      autoPro ? 'assigned' : 'open',
      assignedProId: autoPro?.id || null,
      leadId,
      createdAt:   new Date(),
    });

    const finalLead = await D.collection('leads').findOne({ id: leadId });
    return json({
      ok: true,
      lead: stripPwd(finalLead),
      autoMatched: !!autoPro,
      autoMatchedPro: autoPro ? { id: autoPro.id, businessName: autoPro.businessName, rating: autoPro.rating } : null,
    });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

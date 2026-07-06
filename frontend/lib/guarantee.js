/**
 * lib/guarantee.js — Guarantee Rules Engine
 *
 * Determines refund eligibility deterministically from stored events + timestamps.
 * Every decision is reproducible from the DB without side effects.
 *
 * SLA constants:
 *   CONTACT_SLA   = 4 hours  (pro must send first outreach within this)
 *   RESPONSE_WIN  = 72 hours (client has this long to reply before refund eligible)
 *   EVAL_DELAY    = 73 hours after first contact (buffer for async eval)
 */

export const SLA = {
  CONTACT_MS:   4  * 60 * 60 * 1000,   // 4 h
  RESPONSE_MS:  72 * 60 * 60 * 1000,   // 72 h
  EVAL_DELAY_MS:73 * 60 * 60 * 1000,   // 73 h (evaluation starts after response window)
};

/**
 * Evaluate refund eligibility for a single pro/lead pairing.
 *
 * @param {object} reveal     - LeadUnlock/reveal record { proId, leadId, revealedAt, creditCost }
 * @param {object[]} events   - All engagement log events for this {proId, leadId}
 * @param {object} lead       - The lead document
 * @param {object|null} flag  - guarantee_flags record for this proId (if any)
 *
 * @returns {object} Decision:
 *   {
 *     decision:      'auto_full' | 'auto_partial' | 'auto_none' | 'manual_review',
 *     refundCredits: number,
 *     reason:        string,
 *     factors:       object,
 *     eligibleAt:    Date,    // earliest time this can be processed
 *     readyToProcess: boolean,
 *   }
 */
export function evaluateRefund(reveal, events, lead, flag = null) {
  const now = Date.now();
  const revealedAt = new Date(reveal.revealedAt).getTime();
  const cost = reveal.creditCost ?? 5;

  // ── Collect event timestamps ────────────────────────────────────────────
  const contactEvts   = events.filter(e => e.event === 'contact').sort((a,b) => new Date(a.timestamp)-new Date(b.timestamp));
  const respondEvts   = events.filter(e => e.event === 'respond');
  const hiredEvts     = events.filter(e => e.event === 'hired_elsewhere');
  const fraudEvts     = events.filter(e => e.event === 'fraud_flag');

  const firstContact  = contactEvts[0] ? new Date(contactEvts[0].timestamp).getTime() : null;
  const hasResponse   = respondEvts.length > 0;
  const hiredElsewhere= hiredEvts.length > 0;
  const hasFraud      = fraudEvts.length > 0 || (flag?.score ?? 0) >= 50;

  const contactedWithinSLA = firstContact !== null && (firstContact - revealedAt) <= SLA.CONTACT_MS;
  const contactedLate      = firstContact !== null && (firstContact - revealedAt) > SLA.CONTACT_MS;
  const notContacted       = firstContact === null;

  const eligibleAt = new Date(revealedAt + SLA.EVAL_DELAY_MS);
  const readyToProcess = now >= eligibleAt.getTime();

  const factors = {
    revealedAt: new Date(revealedAt).toISOString(),
    firstContactAt: firstContact ? new Date(firstContact).toISOString() : null,
    contactedWithinSLA,
    contactedLate,
    notContacted,
    hasResponse,
    hiredElsewhere,
    hasFraud,
    contactAttempts: contactEvts.length,
    respondAttempts: respondEvts.length,
    abuseScore: flag?.score ?? 0,
    creditCost: cost,
  };

  // ── Decision tree ─────────────────────────────────────────────────────────
  // FRAUD / ABUSE → no refund
  if (hasFraud) {
    return { decision: 'auto_none', refundCredits: 0, reason: 'Fraud or abuse flag on pro account', factors, eligibleAt, readyToProcess };
  }

  // HIRED ELSEWHERE → no refund
  if (hiredElsewhere) {
    return { decision: 'auto_none', refundCredits: 0, reason: 'Client confirmed hired elsewhere — lead was valid', factors, eligibleAt, readyToProcess };
  }

  // NOT CONTACTED → pro's fault, no refund
  if (notContacted) {
    return { decision: 'auto_none', refundCredits: 0, reason: 'Pro did not contact the client — guarantee requires contact attempt', factors, eligibleAt, readyToProcess };
  }

  // CLIENT RESPONDED → lead worked, no refund
  if (hasResponse) {
    return { decision: 'auto_none', refundCredits: 0, reason: 'Client responded to the pro — lead was engaged', factors, eligibleAt, readyToProcess };
  }

  // CONTACTED WITHIN SLA + NO RESPONSE → full refund
  if (contactedWithinSLA && !hasResponse) {
    return { decision: 'auto_full', refundCredits: cost, reason: `Pro contacted within SLA (${Math.round((firstContact - revealedAt)/60000)} min) and client did not respond within ${SLA.RESPONSE_MS/3600000}h`, factors, eligibleAt, readyToProcess };
  }

  // CONTACTED LATE + NO RESPONSE → partial refund
  if (contactedLate && !hasResponse) {
    const lateMins = Math.round((firstContact - revealedAt) / 60000);
    const partial  = Math.ceil(cost * 0.5);
    return { decision: 'auto_partial', refundCredits: partial, reason: `Pro contacted late (${lateMins} min after SLA). Partial refund of ${partial} credits`, factors, eligibleAt, readyToProcess };
  }

  // AMBIGUOUS → manual review
  return { decision: 'manual_review', refundCredits: 0, reason: 'Ambiguous case — requires admin review', factors, eligibleAt, readyToProcess };
}

/**
 * Compute pro abuse score from their history.
 * Returns 0-100.
 */
export function computeProAbuseScore(recentDecisions, engagementLogs, allRefunds) {
  let score = 0;

  // Excessive refund requests (>3 in 30d) → +30
  const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const recentRefunds = (allRefunds || []).filter(r => new Date(r.createdAt).getTime() > thirtyDaysAgo);
  if (recentRefunds.length > 3)  score += 30;
  if (recentRefunds.length > 6)  score += 20;

  // Low response effort (contact messages < 100 chars) → +20
  const contactLogs = (engagementLogs || []).filter(e => e.event === 'contact' && (e.data?.messageLength ?? 200) < 100);
  if (contactLogs.length > 2) score += 20;

  // Fast contact + immediate refund request → +25
  const fastPatterns = (recentDecisions || []).filter(d => {
    const f = d.factors;
    return f && f.firstContactAt && f.contactedWithinSLA && f.contactAttempts === 1;
  });
  if (fastPatterns.length > 2) score += 25;

  return Math.min(100, score);
}

/**
 * Compute client abuse score from their lead submissions.
 */
export function computeClientAbuseScore(recentLeads, engagementLogs) {
  let score = 0;

  // Repeated ghosting (>50% no-response) → +30
  const totalReveals = (recentLeads || []).filter(l => (l.revealedBy || []).length > 0).length;
  const responded    = (engagementLogs || []).filter(e => e.event === 'respond').length;
  if (totalReveals > 2 && responded / totalReveals < 0.3) score += 30;

  // Duplicate leads (same service + ZIP in 7d) → +40
  const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const recent = (recentLeads || []).filter(l => new Date(l.createdAt).getTime() > sevenDaysAgo);
  const seen = new Set();
  for (const l of recent) {
    const key = `${l.serviceSlug}_${l.zip}`;
    if (seen.has(key)) { score += 40; break; }
    seen.add(key);
  }

  return Math.min(100, score);
}

/**
 * lib/scoring.js — Deterministic lead scoring engine
 *
 * IntentScore (0-100):
 *   messageQuality (0-40): length, specificity, number/date presence
 *   budgetRealism  (0-25): budget in realistic range for the service category
 *   urgency        (0-15): preferred date set, urgent keywords
 *   userHistory    (0-20): client's past jobs, no abuse flags
 *
 * HPS (Hire Probability Score 0-100):
 *   Lead_Quality * 0.35 + User_Intent * 0.25 + Market_Conditions * 0.15 + Pro_Fit * 0.25
 *
 * Thresholds:
 *   HPS >= 65 → guaranteed
 *   HPS >= 40 → standard
 *   HPS <  40 → low_confidence
 */

// ── Budget realism ranges per service (USD) ─────────────────────────────────
const BUDGET_RANGES = {
  plumbing:   [75, 3000], electrical: [100, 5000], hvac:      [100, 8000],
  roofing:    [500, 20000], lawn: [50, 2000], painting:   [200, 8000],
  cleaning:   [80, 400],  handyman:   [60, 500],  kitchen:   [1000, 30000],
  bathroom:   [500, 20000], pest:   [80, 500], flooring:   [300, 10000],
  'pool-spa': [100, 3000], default:   [50, 20000],
};

const URGENT_WORDS = /asap|urgent|emergency|immediately|today|tonight|right away|critical|burst|flood|leak|no heat|no ac/i;

/**
 * Compute intent score for a lead.
 * @param {object} lead   - The lead document from MongoDB
 * @param {object|null} clientProfile - client_profiles doc (optional)
 * @param {number} abuseScore - pre-computed client abuse score (0-100)
 * @returns {{ intentScore, breakdown }}
 */
export function computeIntentScore(lead, clientProfile = null, abuseScore = 0) {
  const details = (lead.details || '').trim();
  const budget  = parseBudget(lead.budget || '');
  const slug    = lead.serviceSlug || 'default';

  // ── messageQuality (0-40) ───────────────────────────────────────────────
  let mqScore = 0;
  const words = details.split(/\s+/).filter(Boolean).length;
  if (words >= 5)   mqScore += 10;
  if (words >= 15)  mqScore += 10;
  if (words >= 30)  mqScore += 10;
  if (/\d/.test(details)) mqScore += 5;          // contains a number
  if (lead.phone?.trim()?.length > 7) mqScore += 5;
  mqScore = Math.min(mqScore, 40);

  // ── budgetRealism (0-25) ────────────────────────────────────────────────
  let brScore = 0;
  if (budget !== null) {
    const [lo, hi] = BUDGET_RANGES[slug] || BUDGET_RANGES.default;
    if (budget >= lo && budget <= hi) brScore = 25;
    else if (budget >= lo * 0.5 && budget <= hi * 2) brScore = 10;
    // else 0 (unrealistic)
  } else {
    brScore = 8; // no budget given — neutral
  }

  // ── urgency (0-15) ───────────────────────────────────────────────────────
  let urgScore = 0;
  if (lead.preferredDate) urgScore += 10;
  if (URGENT_WORDS.test(details)) urgScore += 5;
  urgScore = Math.min(urgScore, 15);

  // ── userHistory (0-20) ──────────────────────────────────────────────────
  let histScore = 10; // neutral default
  if (clientProfile) {
    const completedJobs = clientProfile.completedJobs || 0;
    if (completedJobs >= 1)  histScore += 5;
    if (completedJobs >= 3)  histScore += 5;
  }
  // Penalize abuse
  if (abuseScore >= 50) histScore = Math.max(0, histScore - 10);
  if (abuseScore >= 75) histScore = 0;
  histScore = Math.min(histScore, 20);

  const intentScore = Math.min(100, Math.round(mqScore + brScore + urgScore + histScore));
  return {
    intentScore,
    breakdown: { messageQuality: mqScore, budgetRealism: brScore, urgency: urgScore, userHistory: histScore },
  };
}

/**
 * Compute Hire Probability Score.
 * @param {object} params
 * @param {number} params.leadQuality      - 0-100 (verifications + intent)
 * @param {number} params.userIntent       - intentScore (0-100)
 * @param {number} params.marketConditions - 0-100 (category demand / supply ratio)
 * @param {number} params.proFit           - 0-100 (pro match quality, default 70 at creation time)
 * @returns {number} HPS 0-100
 */
export function computeHPS({ leadQuality, userIntent, marketConditions, proFit = 70 }) {
  return Math.min(100, Math.round(
    leadQuality    * 0.35 +
    userIntent     * 0.25 +
    marketConditions * 0.15 +
    proFit         * 0.25
  ));
}

/**
 * Compute leadQuality from verification status.
 * emailVerified + phoneVerified → 100
 * only email → 60
 * neither → 25 (but non-zero since client left details)
 */
export function computeLeadQuality(emailVerified, phoneVerified, intentScore) {
  const verScore = emailVerified && phoneVerified ? 100
    : emailVerified ? 60
    : phoneVerified ? 40
    : 25;
  return Math.round((verScore * 0.5) + (intentScore * 0.5));
}

/**
 * Compute market demand score (0-100) for a service slug.
 * Simple: more leads in last 30 days = higher demand → better conversion.
 * Returns a cached/computed value — call with recent leads count.
 */
export function marketDemandScore(recentLeadCount) {
  // 0 leads → 20 (unknown), 5 leads → 50, 20+ leads → 90
  if (recentLeadCount <= 0) return 20;
  if (recentLeadCount >= 20) return 90;
  return Math.round(20 + (recentLeadCount / 20) * 70);
}

/**
 * Classify lead type from HPS.
 */
export function classifyLead(hps) {
  if (hps >= 65) return 'guaranteed';
  if (hps >= 40) return 'standard';
  return 'low_confidence';
}

/**
 * Max buyers (unlock cap) per lead type.
 */
export function maxBuyersForType(leadType) {
  return { guaranteed: 3, standard: 5, low_confidence: 10 }[leadType] ?? 5;
}

// ── Helpers ──────────────────────────────────────────────────────────────────
function parseBudget(raw) {
  if (!raw) return null;
  const m = String(raw).replace(/[,$\s]/g, '').match(/\d+(?:\.\d+)?/);
  return m ? parseFloat(m[0]) : null;
}

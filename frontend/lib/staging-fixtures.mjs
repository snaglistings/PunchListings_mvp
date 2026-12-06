import { createHash } from 'node:crypto';
import { INDUSTRIES, SERVICES, SKILLS } from './industries-data.js';
import { STAGING_PROVISIONING_ID } from './staging-schema.mjs';

const EPOCH = new Date('2026-12-06T00:00:00.000Z');
// Precomputed deterministic bcrypt hash for the synthetic-only acceptance password
// "staging-acceptance-only" (fixed salt). Kept as a constant so fixture generation
// has no package dependency and remains byte-identical across environments.
export const SYNTHETIC_PASSWORD_HASH = '$2b$10$abcdefghijklmnopqrstuu44Z7i1J0fnc.N.DNRYTy.yEwPzyd9Vi';
const PASSWORD_HASH = SYNTHETIC_PASSWORD_HASH;

const id = (name) => `pl-staging-v1:${name}`;
const cloneDate = () => new Date(EPOCH);

function stable(value) {
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stable(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function tagged(document) {
  const record = {
    ...document,
    _id: document.id,
    provisioningId: STAGING_PROVISIONING_ID,
  };
  record.fixtureHash = hashFixtureDocument(record);
  return record;
}

export function hashFixtureDocument(document) {
  const value = { ...document };
  delete value.fixtureHash;
  return createHash('sha256').update(stable(value)).digest('hex');
}

function buildTaxonomy() {
  const industries = INDUSTRIES.map((row) => ({
    ...row,
    id: id(`industry:${row.slug}`),
    createdAt: cloneDate(),
    updatedAt: cloneDate(),
  }));
  const industryBySlug = new Map(industries.map((row) => [row.slug, row]));
  const services = SERVICES.map((row) => {
    const industry = industryBySlug.get(row.industrySlug);
    if (!industry) throw new Error(`Taxonomy service has no industry: ${row.slug}`);
    return {
      ...row,
      id: id(`service:${row.slug}`),
      industryId: industry.id,
      createdAt: cloneDate(),
      updatedAt: cloneDate(),
    };
  });
  const serviceBySlug = new Map(services.map((row) => [row.slug, row]));
  const skills = SKILLS.map((row) => {
    const service = serviceBySlug.get(row.serviceSlug);
    const industry = industryBySlug.get(row.industrySlug);
    if (!service || !industry) throw new Error(`Taxonomy skill has unresolved references: ${row.slug}`);
    return {
      ...row,
      id: id(`skill:${row.slug}`),
      serviceId: service.id,
      industryId: industry.id,
      createdAt: cloneDate(),
      updatedAt: cloneDate(),
    };
  });
  return { industries, services, skills };
}

function totalForLineItems(lineItems, markupPercent, taxPercent) {
  const subtotal = Number(lineItems.reduce((sum, row) => sum + row.qty * row.unitPrice, 0).toFixed(2));
  const markupAmt = Number((subtotal * markupPercent / 100).toFixed(2));
  const taxAmt = Number(((subtotal + markupAmt) * taxPercent / 100).toFixed(2));
  return {
    subtotal,
    markupAmt,
    taxAmt,
    total: Number((subtotal + markupAmt + taxAmt).toFixed(2)),
  };
}

export function buildStagingFixtures() {
  const taxonomy = buildTaxonomy();
  const service = taxonomy.services.find((row) => row.active !== false) || taxonomy.services[0];
  const skill = taxonomy.skills.find((row) => row.serviceSlug === service.slug);
  if (!service || !skill) throw new Error('Canonical taxonomy is missing a fixture service or skill');
  const industry = taxonomy.industries.find((row) => row.id === service.industryId);
  const homeownerId = id('user:homeowner');
  const proUserId = id('user:professional');
  const adminId = id('user:administrator');
  const clientProfileId = id('client-profile:homeowner');
  const proId = id('pro-profile:professional');
  const leadId = id('lead:revealed');
  const paymentId = id('payment:credits-purchase');
  const refundId = id('refund:partial');
  const creditRows = [
    { id: id('credits:grant'), proId, amount: 10, type: 'admin_grant', cost: 0, status: 'paid', source: 'synthetic_fixture', createdAt: cloneDate() },
    { id: id('credits:purchase'), proId, amount: 20, type: 'purchase', cost: 27, baseCost: 30, discount: 3, couponCode: 'STAGING10', paymentTransactionId: paymentId, status: 'paid', source: 'synthetic_fixture', createdAt: cloneDate() },
    { id: id('credits:reveal'), proId, leadId, amount: -5, type: 'reveal', cost: 5, status: 'paid', source: 'synthetic_fixture', createdAt: cloneDate() },
    { id: id('credits:refund'), proId, leadId, amount: 2, type: 'refund', status: 'paid', refundDecisionId: refundId, source: 'synthetic_fixture', createdAt: cloneDate() },
  ];
  const balance = creditRows.reduce((sum, row) => sum + row.amount, 0);
  if (balance !== 27 || creditRows[1].cost !== 30 - 3 || creditRows[2].amount !== -5 || creditRows[3].amount !== 2) {
    throw new Error('Synthetic financial fixture failed its credit-ledger reconciliation');
  }

  const user = (userId, name, email, role) => ({
    id: userId,
    name,
    email,
    password: PASSWORD_HASH,
    role,
    isModerator: role === 'admin',
    acceptedTos: null,
    acceptedPrivacy: null,
    acceptedGuidelines: null,
    createdAt: cloneDate(),
  });
  const quoteId = id('quote:service');
  const lineItems = [
    { desc: 'Synthetic service labor', qty: 1, unitPrice: 100 },
    { desc: 'Synthetic materials', qty: 1, unitPrice: 25 },
  ];
  const totals = totalForLineItems(lineItems, 10, 8);
  const commonQuote = {
    leadId,
    proId,
    clientName: 'Synthetic Homeowner',
    lineItems,
    markup: 10,
    tax: 8,
    notes: 'Synthetic acceptance fixture; no external payment.',
    ...totals,
    createdAt: cloneDate(),
    provisioningId: STAGING_PROVISIONING_ID,
  };

  const documents = {
    users: [
      user(homeownerId, 'Synthetic Homeowner', 'homeowner@staging.invalid', 'client'),
      user(proUserId, 'Synthetic Professional', 'professional@staging.invalid', 'pro'),
      user(adminId, 'Synthetic Administrator', 'administrator@staging.invalid', 'admin'),
    ],
    client_profiles: [{
      id: clientProfileId,
      userId: homeownerId,
      firstName: 'Synthetic',
      lastName: 'Homeowner',
      street: '',
      city: 'Atlanta',
      state: 'GA',
      zipcode: '30308',
      email: 'homeowner@staging.invalid',
      phone: '',
      inspirationImages: [],
      favorites: [proId],
      moodboard: [],
      createdAt: cloneDate(),
    }],
    pro_profiles: [{
      id: proId,
      userId: proUserId,
      businessName: 'Synthetic Home Services',
      ownerName: 'Synthetic Professional',
      firstName: 'Synthetic',
      lastName: 'Professional',
      email: 'professional@staging.invalid',
      phone: '',
      city: 'Atlanta',
      state: 'GA',
      zipcode: '30308',
      services: [service.slug],
      serviceIds: [service.id],
      industryId: industry.id,
      skillIds: [skill.id],
      credits: balance,
      hourlyRate: 75,
      rating: 5,
      reviewsCount: 1,
      hireCount: 0,
      badges: ['Synthetic'],
      portfolio: [],
      verifiedEmail: true,
      verifiedPhone: false,
      autoMatch: { enabled: false, services: [service.slug], radiusMiles: 0 },
      createdAt: cloneDate(),
    }],
    industries: taxonomy.industries,
    services: taxonomy.services,
    skills: taxonomy.skills,
    pro_skills: [{
      id: id('pro-skill:professional'),
      proId,
      skillId: skill.id,
      createdAt: cloneDate(),
    }],
    settings: [{
      id: 'global',
      siteName: 'PunchListings STAGING',
      tagline: 'Synthetic staging acceptance',
      theme: 'blue-collar',
      logoUrl: '',
      headerLabels: { findPros: 'Find Pros', forPros: 'For Pros', howItWorks: 'How It Works' },
      ctaLabel: 'Find Pros',
      creditsPerMonth: 20,
      leadCost: 5,
      synthetic: true,
      createdAt: cloneDate(),
      updatedAt: cloneDate(),
    }],
    pricing_overrides: [{
      id: id('pricing:service-zip'),
      serviceSlug: service.slug,
      zip: '30308',
      creditCost: 5,
      note: 'Synthetic acceptance fixture',
      adminId,
      active: true,
      createdAt: cloneDate(),
    }],
    coupons: [{
      id: id('coupon:staging10'),
      code: 'STAGING10',
      percentOff: 10,
      amountOff: 0,
      maxUses: 5,
      timesUsed: 1,
      disabled: false,
      synthetic: true,
      createdAt: cloneDate(),
    }],
    leads: [{
      id: leadId,
      clientId: homeownerId,
      name: 'Synthetic Homeowner',
      email: 'homeowner@staging.invalid',
      phone: '',
      zip: '30308',
      address: '',
      lat: 33.7701,
      lng: -84.3677,
      serviceId: service.id,
      serviceSlug: service.slug,
      details: 'Deterministic synthetic lead for staging acceptance.',
      budget: '$200-$500',
      preferredDate: null,
      consent: true,
      status: 'revealed',
      revealedBy: [proId],
      assignedProId: proId,
      creditCost: 5,
      basePrice: 5,
      priceReason: 'Synthetic fixed acceptance price',
      intentScore: 80,
      verifiedEmail: false,
      verifiedPhone: false,
      isExclusive: false,
      expiresAt: new Date('2027-01-06T00:00:00.000Z'),
      createdAt: cloneDate(),
    }],
    lead_scores: [{
      id: id('lead-score:revealed'),
      leadId,
      intentScore: 80,
      hps: 70,
      leadType: 'standard',
      maxBuyers: 5,
      leadQuality: 'synthetic',
      marketConditions: 50,
      emailVerified: false,
      phoneVerified: false,
      createdAt: cloneDate(),
      updatedAt: cloneDate(),
    }],
    lead_engagement_logs: [{
      id: id('engagement:reply'),
      leadId,
      proId,
      event: 'respond',
      timestamp: cloneDate(),
      source: 'synthetic_fixture',
    }],
    payment_transactions: [{
      id: paymentId,
      sessionId: 'synthetic-stage-session-v1',
      proId,
      packageId: 'synthetic-20-credit',
      credits: 20,
      amount: 27,
      baseAmount: 30,
      discount: 3,
      currency: 'usd',
      status: 'complete',
      paymentStatus: 'paid',
      couponCode: 'STAGING10',
      couponApplied: true,
      provider: 'synthetic',
      synthetic: true,
      createdAt: cloneDate(),
      updatedAt: cloneDate(),
    }],
    refund_decisions: [{
      id: refundId,
      leadId,
      proId,
      decision: 'admin_partial',
      refundCredits: 2,
      reason: 'Synthetic partial-refund reconciliation fixture',
      factors: { synthetic: true },
      status: 'applied',
      appliedAt: cloneDate(),
      createdAt: cloneDate(),
    }],
    credits_transactions: creditRows,
    quotes: [{
      id: quoteId,
      ...commonQuote,
      status: 'sent',
    }],
    invoices: [{
      id: id('invoice:service'),
      quoteId,
      ...commonQuote,
      status: 'unpaid',
    }],
    reviews: [{
      id: id('review:professional'),
      proId,
      authorId: homeownerId,
      author: 'Synthetic Homeowner',
      rating: 5,
      comment: 'Synthetic acceptance review.',
      createdAt: cloneDate(),
    }],
    notifications: [{
      id: id('notification:lead'),
      userId: proUserId,
      type: 'lead_new',
      title: 'Synthetic staging lead',
      body: 'Synthetic acceptance notification; no provider delivery.',
      link: '/pro/dashboard',
      read: false,
      createdAt: cloneDate(),
    }],
  };

  const taggedDocuments = Object.fromEntries(
    Object.entries(documents).map(([collection, rows]) => [collection, rows.map(tagged)]),
  );
  const hashes = Object.fromEntries(
    Object.entries(taggedDocuments).map(([collection, rows]) => [collection, rows.map((row) => row.fixtureHash)]),
  );
  return {
    id: STAGING_PROVISIONING_ID,
    version: 1,
    documents: taggedDocuments,
    hashes,
    expected: {
      roleCounts: { client: 1, pro: 1, admin: 1 },
      canonicalTaxonomyCounts: { industries: INDUSTRIES.length, services: SERVICES.length, skills: SKILLS.length },
      creditBalance: balance,
      creditLedgerSum: balance,
      purchaseCredits: 20,
      paymentAmount: 27,
      paymentBaseAmount: 30,
      couponDiscount: 3,
      revealedLeadCost: 5,
      partialRefundCredits: 2,
      quoteInvoiceTotal: totals.total,
    },
  };
}

export function verifyStagingFixtureReconciliation(fixture = buildStagingFixtures()) {
  const rows = fixture.documents.credits_transactions;
  const pro = fixture.documents.pro_profiles[0];
  const ledger = rows.reduce((sum, row) => sum + row.amount, 0);
  const purchase = rows.find((row) => row.type === 'purchase');
  const payment = fixture.documents.payment_transactions[0];
  const reveal = rows.find((row) => row.type === 'reveal');
  const refund = rows.find((row) => row.type === 'refund');
  const coupon = fixture.documents.coupons[0];
  const quote = fixture.documents.quotes[0];
  const invoice = fixture.documents.invoices[0];
  const homeowner = fixture.documents.users.find((row) => row.role === 'client');
  const professional = fixture.documents.users.find((row) => row.role === 'pro');
  const administrator = fixture.documents.users.find((row) => row.role === 'admin');
  const clientProfile = fixture.documents.client_profiles[0];
  const service = fixture.documents.services.find((row) => row.id === pro.serviceIds[0]);
  const skill = fixture.documents.skills.find((row) => row.id === pro.skillIds[0]);
  const lead = fixture.documents.leads[0];
  const refundDecision = fixture.documents.refund_decisions[0];
  const checks = {
    walletMatchesLedger: pro.credits === ledger,
    paymentMatchesPurchase: payment.credits === purchase.amount && payment.amount === purchase.cost,
    couponMathMatches: payment.baseAmount - payment.discount === payment.amount && purchase.baseCost === payment.baseAmount && purchase.discount === payment.discount && coupon.timesUsed === 1,
    leadRevealMatchesCharge: Math.abs(reveal.amount) === lead.creditCost && reveal.leadId === lead.id && reveal.proId === pro.id,
    refundMatchesDecision: refund.amount === refundDecision.refundCredits && refund.refundDecisionId === refundDecision.id && refundDecision.leadId === lead.id && refundDecision.proId === pro.id,
    quoteMatchesInvoice: quote.total === invoice.total && quote.subtotal === invoice.subtotal && quote.id === invoice.quoteId && quote.leadId === invoice.leadId,
    syntheticPaymentHasNoStripeSession: !purchase.stripeSessionId && payment.provider === 'synthetic',
    userAndProfileLinksMatch: Boolean(homeowner && professional && administrator && clientProfile.userId === homeowner.id && pro.userId === professional.id),
    taxonomyLinksMatch: Boolean(service && skill && service.industryId === skill.industryId && skill.serviceId === service.id && skill.industryId === service.industryId),
    leadAndProfessionalLinksMatch: lead.clientId === homeowner?.id && lead.assignedProId === pro.id && lead.serviceId === service?.id && lead.revealedBy.includes(pro.id),
    proSkillLinkMatches: fixture.documents.pro_skills.some((row) => row.proId === pro.id && row.skillId === skill?.id),
    purchaseReferencesPayment: purchase.paymentTransactionId === payment.id && payment.proId === pro.id,
  };
  if (Object.values(checks).some((value) => !value)) {
    throw new Error('Synthetic staging financial reconciliation failed');
  }
  return checks;
}

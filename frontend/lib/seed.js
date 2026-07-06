import bcrypt from 'bcryptjs';
import { v4 as uuidv4 } from 'uuid';
import { ZIPS } from './zips.js';
import {
  CATEGORIES,
  SKILLS,
  SERVICE_TO_CATEGORY_SLUG,
  SERVICE_SKILLS,
} from './categories-data.js';

const SERVICES = [
  { slug: 'plumbing',   name: 'Plumbing',            icon: 'Wrench',       desc: 'Leaks, installs, drains',     creditCost: 5  },
  { slug: 'electrical', name: 'Electrical',           icon: 'Zap',          desc: 'Wiring, fixtures, panels',    creditCost: 6  },
  { slug: 'hvac',       name: 'HVAC',                 icon: 'Wind',         desc: 'AC, heating, ducts',          creditCost: 7  },
  { slug: 'roofing',    name: 'Roofing',              icon: 'Home',         desc: 'Repair, replace, inspect',    creditCost: 8  },
  { slug: 'lawn',       name: 'Lawn & Landscaping',   icon: 'Trees',        desc: 'Mowing, design, sod',         creditCost: 4  },
  { slug: 'painting',   name: 'Painting',             icon: 'PaintBucket',  desc: 'Interior & exterior',         creditCost: 5  },
  { slug: 'cleaning',   name: 'House Cleaning',       icon: 'Sparkles',     desc: 'Deep, weekly, move-out',      creditCost: 3  },
  { slug: 'handyman',   name: 'Handyman',             icon: 'Hammer',       desc: 'Small jobs & repairs',        creditCost: 4  },
  { slug: 'kitchen',    name: 'Kitchen Remodel',      icon: 'ChefHat',      desc: 'Cabinets, counters',          creditCost: 10 },
  { slug: 'bathroom',   name: 'Bathroom Remodel',     icon: 'Bath',         desc: 'Tile, fixtures, vanities',    creditCost: 9  },
  { slug: 'pest',       name: 'Pest Control',         icon: 'Bug',          desc: 'Inspection & treatment',      creditCost: 4  },
  { slug: 'flooring',   name: 'Flooring',             icon: 'Square',       desc: 'Hardwood, tile, LVP',         creditCost: 6  },
];

const PORTFOLIO = [
  'https://images.unsplash.com/photo-1653427603077-ac6d7d702a95?crop=entropy&cs=srgb&fm=jpg&w=800&q=80',
  'https://images.pexels.com/photos/2724749/pexels-photo-2724749.jpeg?auto=compress&cs=tinysrgb&w=800',
  'https://images.pexels.com/photos/1669799/pexels-photo-1669799.jpeg?auto=compress&cs=tinysrgb&w=800',
  'https://images.unsplash.com/photo-1630840450974-7c7ddad8bdfe?crop=entropy&cs=srgb&fm=jpg&w=800&q=80',
  'https://images.pexels.com/photos/2724748/pexels-photo-2724748.jpeg?auto=compress&cs=tinysrgb&w=800',
  'https://images.pexels.com/photos/1909791/pexels-photo-1909791.jpeg?auto=compress&cs=tinysrgb&w=800',
  'https://images.unsplash.com/photo-1637177938129-0bc6a663a315?crop=entropy&cs=srgb&fm=jpg&w=800&q=80',
  'https://images.pexels.com/photos/280232/pexels-photo-280232.jpeg?auto=compress&cs=tinysrgb&w=800'
];

const BADGES = ['Verified Pro', 'Top Rated', 'Rising Star', 'Elite Service', 'Featured', 'Fast Responder'];

function pick(arr, n) {
  const copy = [...arr];
  const out = [];
  for (let i = 0; i < n && copy.length; i++) {
    out.push(copy.splice(Math.floor(Math.random() * copy.length), 1)[0]);
  }
  return out;
}

function proAvatar(seed) {
  return `https://i.pravatar.cc/200?img=${(seed % 70) + 1}`;
}

export async function seedDatabase(db) {
  // Settings
  await db.collection('settings').deleteMany({});
  await db.collection('settings').insertOne({
    id: 'global',
    siteName: 'Punchlistings',
    tagline: 'Hire trusted local pros',
    theme: 'blue-collar',
    logoUrl: '',
    headerLabels: { findPros: 'Find Pros', forPros: 'For Pros', howItWorks: 'How It Works' },
    ctaLabel: 'Find Pros',
    creditsPerMonth: 20,
    leadCost: 5,
    updatedAt: new Date()
  });

  // Services
  await db.collection('services').deleteMany({});
  const services = SERVICES.map((s) => ({ id: uuidv4(), ...s }));
  await db.collection('services').insertMany(services);

  // Categories
  await db.collection('categories').deleteMany({});
  const categories = CATEGORIES.map((c) => ({ id: uuidv4(), ...c, createdAt: new Date() }));
  await db.collection('categories').insertMany(categories);
  const catBySlug = Object.fromEntries(categories.map((c) => [c.slug, c]));

  // Skills
  await db.collection('skills').deleteMany({});
  const skills = SKILLS.map((s) => ({
    id: uuidv4(),
    ...s,
    categoryId: catBySlug[s.categorySlug]?.id ?? null,
    createdAt: new Date(),
  }));
  await db.collection('skills').insertMany(skills);
  const skillBySlug = Object.fromEntries(skills.map((s) => [s.slug, s]));

  // Users + Pro profiles
  await db.collection('users').deleteMany({});
  await db.collection('pro_profiles').deleteMany({});
  await db.collection('client_profiles').deleteMany({});

  const hash = (p) => bcrypt.hashSync(p, 8);

  const adminUser = {
    id: uuidv4(), name: 'Site Admin', email: 'admin@punchlistings.com',
    password: hash('admin123'), role: 'admin', isModerator: true,
    acceptedTos: { at: new Date(), version: '2026-01-01' },
    acceptedPrivacy: { at: new Date(), version: '2026-01-01' },
    createdAt: new Date()
  };
  const subAdminUser = {
    id: uuidv4(), name: 'Sub Admin', email: 'subadmin@punchlistings.com',
    password: hash('subadmin123'), role: 'subAdmin', isModerator: false,
    acceptedTos: { at: new Date(), version: '2026-01-01' },
    acceptedPrivacy: { at: new Date(), version: '2026-01-01' },
    createdAt: new Date()
  };
  const moderatorUser = {
    id: uuidv4(), name: 'Content Mod', email: 'mod@punchlistings.com',
    password: hash('mod123'), role: 'moderator', isModerator: true,
    acceptedTos: { at: new Date(), version: '2026-01-01' },
    acceptedPrivacy: { at: new Date(), version: '2026-01-01' },
    createdAt: new Date()
  };
  const clientUser = {
    id: uuidv4(), name: 'Demo Client', email: 'client@example.com',
    password: hash('client123'), role: 'client', phone: '404-555-0100',
    firstName: 'Demo', lastName: 'Client', isModerator: false, zip: '30308',
    acceptedTos: { at: new Date(), version: '2026-01-01' },
    acceptedPrivacy: { at: new Date(), version: '2026-01-01' },
    createdAt: new Date()
  };

  const proNames = [
    ['Atlas Plumbing Co.', 'Marcus Atlas', '30309'],
    ['Bright Spark Electric', 'Lena Park', '30312'],
    ['Peak State HVAC', 'Tomas Reyes', '30324'],
    ['Skyline Roofing', 'Jordan Brooks', '30327'],
    ['Evergreen Landscaping', 'Aisha King', '30342'],
    ['Crisp Coat Painting', 'Daniel Kim', '30318'],
    ['Sparkle Squad Cleaning', 'Maya Patel', '30315'],
    ['Handy Hank Services', 'Hank Morrison', '30030'],
    ['Magnolia Kitchens', 'Sara Bellamy', '30067'],
    ['Tile & Tub Bath Co.', 'Eli Chen', '30144'],
    ['Northside Pest Pros', 'Rita Sanchez', '30319'],
    ['Heart Pine Flooring', 'Owen Hayes', '30338'],
    ['Midtown Mechanical', 'Priya Shah', '30308'],
    ['Cedar Creek Decks & More', 'Ben Walters', '30033'],
    ['Sandy Ridge Electric', 'Cheryl Vu', '30350']
  ];

  const proUsers = [];
  const proProfiles = [];
  proNames.forEach((row, idx) => {
    const [biz, name, zip] = row;
    const z = ZIPS[zip];
    const userId = uuidv4();
    const email = `pro${idx + 1}@example.com`;
    proUsers.push({ id: userId, name, email, password: hash('pro123'), role: 'pro',
      firstName: name.split(' ')[0], lastName: name.split(' ').slice(1).join(' '),
      phone: `404-555-0${(200 + idx).toString().slice(-3)}`, isModerator: false,
      createdAt: new Date(Date.now() - idx * 86400000) });
    const serviceCount = 1 + Math.floor(Math.random() * 3);
    const myServices = pick(services, serviceCount);
    const portfolio = pick(PORTFOLIO, 4 + Math.floor(Math.random() * 4));
    const rating = 4.2 + Math.random() * 0.8;
    const reviews = 8 + Math.floor(Math.random() * 220);

    // Derive category and skills from services
    const primaryServiceSlug = myServices[0]?.slug;
    const catSlug = primaryServiceSlug ? SERVICE_TO_CATEGORY_SLUG[primaryServiceSlug] : null;
    const categoryId = catSlug ? (catBySlug[catSlug]?.id ?? null) : null;
    const skillSlugs = [...new Set(myServices.flatMap((s) => SERVICE_SKILLS[s.slug] ?? []))];
    const skillIds = skillSlugs.map((slug) => skillBySlug[slug]?.id).filter(Boolean);

    proProfiles.push({
      id: uuidv4(),
      userId,
      businessName: biz,
      ownerName: name,
      firstName: name.split(' ')[0],
      lastName: name.split(' ').slice(1).join(' '),
      phone: `404-555-0${(200 + idx).toString().slice(-3)}`,
      email: `pro${idx + 1}@example.com`,
      street: `${100 + idx * 11} Peachtree Rd`,
      city: 'Atlanta', state: 'GA', zipcode: zip,
      businessStreet: `${200 + idx * 7} Commerce Dr`,
      businessCity: 'Atlanta', businessState: 'GA', businessZipcode: zip,
      businessPhone: `404-555-0${(300 + idx).toString().slice(-3)}`,
      businessEmail: `hello@${biz.toLowerCase().replace(/[^a-z0-9]/g, '')}.example.com`,
      profileImage: proAvatar(idx + 5),
      businessImage: '',
      sameAsHomeAddress: false,
      avatarUrl: proAvatar(idx + 5),
      bio: `${biz} is a licensed, insured local service business with over a decade of experience. We specialize in quality workmanship at fair prices.`,
      services: myServices.map((s) => s.slug),
      serviceIds: myServices.map((s) => s.id),
      categoryId,
      skillIds,
      zip,
      lat: z.lat + (Math.random() - 0.5) * 0.02,
      lng: z.lng + (Math.random() - 0.5) * 0.02,
      hourlyRate: 60 + Math.floor(Math.random() * 80),
      rating: Math.round(rating * 10) / 10,
      reviewsCount: reviews,
      hireCount: 5 + Math.floor(Math.random() * 80),
      badges: pick(BADGES, 1 + Math.floor(Math.random() * 3)),
      portfolio,
      verifiedPhone: Math.random() > 0.2,
      verifiedEmail: true,
      responseHours: 1 + Math.floor(Math.random() * 8),
      completeness: 70 + Math.floor(Math.random() * 30),
      credits: 20 + Math.floor(Math.random() * 30),
      proInsurances: idx % 3 === 0 ? [{ type: 'General Liability', provider: 'State Farm', policyNumber: `GL-${1000 + idx}`, expiresAt: '2027-01-01' }] : [],
      proLicenses:   idx % 2 === 0 ? [{ type: 'Contractor License', number: `GA-LIC-${5000 + idx}`, state: 'GA', expiresAt: '2026-12-31' }] : [],
      proCertificates: idx % 4 === 0 ? [{ name: 'EPA 608 Certified', issuedBy: 'EPA', issuedAt: '2022-03-15' }] : [],
      createdAt: new Date(Date.now() - idx * 86400000)
    });
  });

  await db.collection('users').insertMany([adminUser, subAdminUser, moderatorUser, clientUser, ...proUsers]);
  await db.collection('pro_profiles').insertMany(proProfiles);

  // Pro skills join collection
  await db.collection('pro_skills').deleteMany({});
  const proSkillDocs = proProfiles.flatMap((pro) =>
    (pro.skillIds || []).map((skillId) => ({ id: uuidv4(), proId: pro.id, skillId, createdAt: new Date() }))
  );
  if (proSkillDocs.length) await db.collection('pro_skills').insertMany(proSkillDocs);
  const moodSeed = [
    { url: PORTFOLIO[0], title: 'Modern kitchen island', note: 'Love the waterfall edge & matte black faucet', category: 'kitchen' },
    { url: PORTFOLIO[1], title: 'Spa bathroom', note: 'Walk-in shower with brushed gold trim', category: 'bathroom' },
    { url: PORTFOLIO[2], title: 'Backyard refresh', note: 'Stone path + low-maintenance plants', category: 'lawn' },
    { url: PORTFOLIO[3], title: 'Accent wall idea', note: 'Deep navy with white wainscoting', category: 'painting' }
  ].map((m) => ({ id: uuidv4(), ...m, createdAt: new Date().toISOString() }));
  await db.collection('client_profiles').insertOne({
    id: uuidv4(),
    userId: clientUser.id,
    firstName: 'Demo', lastName: 'Client',
    street: '456 Maple Ave', address2: 'Apt 3B',
    city: 'Atlanta', state: 'GA', zipcode: '30308',
    phone: '404-555-0100', email: 'client@example.com',
    inspirationImages: [PORTFOLIO[0], PORTFOLIO[1]],
    favorites: [proProfiles[0].id, proProfiles[1].id],
    moodboard: moodSeed
  });

  // Sample leads
  await db.collection('leads').deleteMany({});
  const sampleZips = ['30308', '30309', '30324', '30342', '30032', '30144'];
  const leads = sampleZips.map((zip, i) => {
    const z = ZIPS[zip];
    const svc = services[i % services.length];
    return {
      id: uuidv4(),
      name: ['Jamie L.', 'Robert P.', 'Tasha B.', 'Michael R.', 'Anna K.', 'Devon S.'][i],
      email: `lead${i}@example.com`,
      phone: `404-555-01${(10 + i).toString().padStart(2, '0')}`,
      zip,
      address: `${100 + i * 13} Peachtree St, ${z.city}`,
      lat: z.lat, lng: z.lng,
      serviceId: svc.id, serviceSlug: svc.slug,
      details: `Need help with ${svc.name.toLowerCase()} – please contact me soon.`,
      budget: ['$200-$500', '$500-$1,500', '$1,500-$5,000', '$5,000+'][i % 4],
      preferredDate: new Date(Date.now() + (i + 1) * 86400000),
      consent: true,
      status: i < 2 ? 'revealed' : 'active',
      revealedBy: i < 2 ? [proProfiles[i].id] : [],
      assignedProId: i === 0 ? proProfiles[0].id : null,
      intentScore: [null, 72, 88, 45, 92, 60][i],
      verifiedEmail: i % 2 === 0,
      verifiedPhone: i % 3 === 0,
      isExclusive: i === 4,
      expiresAt: new Date(Date.now() + (15 - i) * 24 * 60 * 60 * 1000),
      createdAt: new Date(Date.now() - i * 3600000)
    };
  });
  await db.collection('leads').insertMany(leads);

  // Sample quotes
  await db.collection('quotes').deleteMany({});
  await db.collection('invoices').deleteMany({});
  const q1 = {
    id: uuidv4(), leadId: leads[0].id, proId: proProfiles[0].id, clientName: leads[0].name,
    lineItems: [
      { desc: 'Service call & diagnostic', qty: 1, unitPrice: 95 },
      { desc: 'Replace kitchen faucet (parts + labor)', qty: 1, unitPrice: 320 }
    ],
    markup: 10, tax: 8, notes: 'Same-day completion. 1-year workmanship warranty.', status: 'sent',
    subtotal: 415, markupAmt: 41.5, taxAmt: 36.52, total: 493.02, createdAt: new Date(Date.now() - 2 * 86400000)
  };
  await db.collection('quotes').insertOne(q1);
  const inv1 = {
    id: uuidv4(), quoteId: q1.id, leadId: q1.leadId, proId: q1.proId, clientName: q1.clientName,
    lineItems: q1.lineItems, markup: q1.markup, tax: q1.tax,
    subtotal: 415, markupAmt: 41.5, taxAmt: 36.52, total: 493.02,
    status: 'unpaid', notes: q1.notes, createdAt: new Date(Date.now() - 86400000)
  };
  await db.collection('invoices').insertOne(inv1);

  // Reviews — generate enough docs per pro so that the synthetic reviewsCount/rating
  // on pro_profiles matches actual review documents. This way the rating $group
  // aggregation in /api/reviews POST won't cause counts to suddenly drop on first
  // organic review.
  await db.collection('reviews').deleteMany({});
  const featuredReviews = [
    { proId: proProfiles[0].id, author: 'Megan T.', rating: 5, comment: 'Marcus was on time, friendly, and did a perfect job fixing our pipes. Highly recommend Atlas Plumbing!' },
    { proId: proProfiles[0].id, author: 'Carlos V.', rating: 5, comment: 'Fair price and excellent communication throughout the whole project.' },
    { proId: proProfiles[0].id, author: 'Sarah M.', rating: 4, comment: 'Really professional and cleaned up after the job. Minor scheduling issue but overall great experience.' },
    { proId: proProfiles[1].id, author: 'Patricia W.', rating: 4, comment: 'Great electrical work on our panel upgrade. Would hire Lena again.' },
    { proId: proProfiles[1].id, author: 'James H.', rating: 5, comment: 'Fast response, transparent pricing, excellent work on our whole-house rewire.' },
    { proId: proProfiles[2].id, author: 'Linda K.', rating: 5, comment: 'Peak State HVAC saved our summer! New AC unit installed in one day.' },
    { proId: proProfiles[3].id, author: 'Tony R.', rating: 4, comment: 'Skyline did a solid job on our roof repair after the storm. Reasonable price.' },
    { proId: proProfiles[4].id, author: 'Nina S.', rating: 5, comment: 'Our lawn has never looked better. Aisha and team are phenomenal landscapers!' }
  ];
  const FILLER_AUTHORS = ['Alex P.', 'Jordan M.', 'Chris D.', 'Riley S.', 'Casey B.', 'Taylor V.', 'Morgan H.', 'Quinn L.', 'Sam K.', 'Avery R.'];
  const FILLER_COMMENTS = [
    'Great service, highly recommend.',
    'Showed up on time and finished the job ahead of schedule.',
    'Fair quote and quality work — will hire again.',
    'Friendly, professional, and respectful of my home.',
    'Solid communication throughout the project.',
    'Cleaned up after the job, very tidy.',
    'Knowledgeable team — explained everything clearly.',
    'Quick response and transparent pricing.',
    'Excellent attention to detail.',
    'Saved us a ton of money compared to other quotes.',
  ];
  const reviewDocs = [];
  for (const pro of proProfiles) {
    const featuredForPro = featuredReviews.filter((r) => r.proId === pro.id);
    const targetCount = Math.max(featuredForPro.length, pro.reviewsCount || 0);
    const targetAvg = pro.rating || 5;
    // Add featured reviews verbatim
    for (const r of featuredForPro) {
      reviewDocs.push({ id: uuidv4(), ...r, createdAt: new Date(Date.now() - Math.random() * 30 * 86400000) });
    }
    // Add filler reviews to reach target count, with ratings clustered around targetAvg
    const remaining = targetCount - featuredForPro.length;
    const sumOfFeatured = featuredForPro.reduce((s, r) => s + r.rating, 0);
    let runningSum = sumOfFeatured;
    for (let i = 0; i < remaining; i++) {
      // Pick rating to drift average toward targetAvg
      const desiredAvg = targetAvg;
      const remainingSlots = remaining - i;
      const idealForTarget = desiredAvg * (i + featuredForPro.length + 1) - runningSum;
      let rating = Math.round(idealForTarget);
      // Add small jitter and clamp 3..5
      rating = Math.max(3, Math.min(5, rating + (Math.random() < 0.3 ? (Math.random() < 0.5 ? -1 : 1) : 0)));
      runningSum += rating;
      reviewDocs.push({
        id: uuidv4(),
        proId: pro.id,
        author: FILLER_AUTHORS[Math.floor(Math.random() * FILLER_AUTHORS.length)],
        rating,
        comment: FILLER_COMMENTS[Math.floor(Math.random() * FILLER_COMMENTS.length)],
        createdAt: new Date(Date.now() - Math.random() * 180 * 86400000),
      });
    }
    // Recompute the actual avg from inserted docs and store on the profile so it stays in sync
    const proDocs = reviewDocs.filter((r) => r.proId === pro.id);
    const actualAvg = proDocs.length ? proDocs.reduce((s, r) => s + r.rating, 0) / proDocs.length : 0;
    pro.rating = Math.round(actualAvg * 10) / 10;
    pro.reviewsCount = proDocs.length;
  }
  if (reviewDocs.length > 0) await db.collection('reviews').insertMany(reviewDocs);
  // Persist the reconciled rating/reviewsCount back to pro_profiles
  for (const pro of proProfiles) {
    await db.collection('pro_profiles').updateOne(
      { id: pro.id },
      { $set: { rating: pro.rating, reviewsCount: pro.reviewsCount } }
    );
  }

  // Credits transactions
  await db.collection('credits_transactions').deleteMany({});
  await db.collection('credits_transactions').insertMany([
    { id: uuidv4(), proId: proProfiles[0].id, amount: 20, type: 'monthly_grant', cost: 0, status: 'paid', createdAt: new Date(Date.now() - 30 * 86400000) },
    { id: uuidv4(), proId: proProfiles[0].id, amount: -5, type: 'reveal', cost: 5, status: 'paid', createdAt: new Date(Date.now() - 5 * 86400000) },
    { id: uuidv4(), proId: proProfiles[0].id, amount: 50, type: 'purchase', cost: 75, status: 'paid', createdAt: new Date(Date.now() - 2 * 86400000) }
  ]);

  // Schedule slots for pro1
  await db.collection('schedule_slots').deleteMany({});
  const pro1Id = proProfiles[0].id;
  const slotDays = [1, 2, 3, 5, 7];
  const slotTimes = [
    { startTime: '08:00', endTime: '10:00' },
    { startTime: '10:00', endTime: '12:00' },
    { startTime: '13:00', endTime: '15:00' },
    { startTime: '15:00', endTime: '17:00' }
  ];
  const schedSlots = [];
  slotDays.forEach(d => {
    const date = new Date(Date.now() + d * 86400000).toISOString().split('T')[0];
    const daySlots = pick(slotTimes, 2);
    daySlots.forEach(t => {
      schedSlots.push({ id: uuidv4(), proId: pro1Id, date, startTime: t.startTime, endTime: t.endTime, isBooked: false, appointmentId: null, createdAt: new Date() });
    });
  });
  if (schedSlots.length > 0) await db.collection('schedule_slots').insertMany(schedSlots);

  // Appointments
  await db.collection('appointments').deleteMany({});
  await db.collection('appointments').insertOne({
    id: uuidv4(), proId: pro1Id, clientId: clientUser.id, clientName: 'Demo Client',
    slotId: schedSlots[0]?.id || null, leadId: leads[0].id,
    date: schedSlots[0]?.date || new Date(Date.now() + 86400000).toISOString().split('T')[0],
    startTime: '08:00', endTime: '10:00', service: 'Plumbing',
    notes: 'Kitchen faucet replacement discussed in chat.', status: 'confirmed',
    createdAt: new Date(Date.now() - 86400000)
  });

  // Chat rooms + messages
  await db.collection('chat_rooms').deleteMany({});
  await db.collection('chat_messages').deleteMany({});
  const room1 = {
    id: uuidv4(), participants: [clientUser.id, proUsers[0].id],
    leadId: leads[0].id, lastMessage: 'See you then! I will bring all the parts.', lastMessageAt: new Date(Date.now() - 3600000),
    createdAt: new Date(Date.now() - 2 * 86400000)
  };
  await db.collection('chat_rooms').insertOne(room1);
  const messages = [
    { senderId: clientUser.id, senderName: 'Demo Client', senderRole: 'client', text: 'Hi Marcus, I saw your profile and would love to get a quote on fixing my kitchen faucet.' },
    { senderId: proUsers[0].id, senderName: 'Marcus Atlas', senderRole: 'pro', text: 'Hi! Thanks for reaching out. I can take a look. What kind of faucet is it and when does it work for you?' },
    { senderId: clientUser.id, senderName: 'Demo Client', senderRole: 'client', text: "It's a standard two-handle faucet. I'm available Saturday morning or anytime next week." },
    { senderId: proUsers[0].id, senderName: 'Marcus Atlas', senderRole: 'pro', text: 'Perfect! I have Saturday at 8AM open. I can diagnose and replace it same day if needed.' },
    { senderId: clientUser.id, senderName: 'Demo Client', senderRole: 'client', text: 'Saturday 8AM works great. See you then!' },
    { senderId: proUsers[0].id, senderName: 'Marcus Atlas', senderRole: 'pro', text: 'See you then! I will bring all the parts.' }
  ];
  const msgDocs = messages.map((m, i) => ({
    id: uuidv4(), roomId: room1.id, ...m, readBy: [m.senderId],
    createdAt: new Date(Date.now() - (messages.length - i) * 600000)
  }));
  await db.collection('chat_messages').insertMany(msgDocs);

  // Forum posts
  await db.collection('forum_posts').deleteMany({});
  await db.collection('forum_comments').deleteMany({});
  const forumPosts = [
    { authorId: proUsers[0].id, authorName: 'Marcus Atlas', authorRole: 'pro', category: 'tips', title: 'How to extend the life of your water heater', body: 'Most homeowners don\'t realize that flushing your water heater annually can double its lifespan. Here\'s how to do it safely...\n\n1. Turn off the power/gas supply\n2. Connect a garden hose to the drain valve\n3. Flush until water runs clear\n4. Close valve, refill, restore power\n\nThis simple 30-minute task can save you $800-$1,500 in premature replacement.', likes: [clientUser.id], commentCount: 1, isPinned: true },
    { authorId: proUsers[1].id, authorName: 'Lena Park', authorRole: 'pro', category: 'tips', title: 'Signs your electrical panel needs upgrading', body: 'An outdated electrical panel is a fire hazard. Watch for these warning signs:\n\n- Breakers that trip frequently\n- Flickering lights\n- Burning smell from panel\n- Using many extension cords\n- Panel is older than 25 years\n\nA modern 200-amp panel typically costs $1,500-$3,000 installed. Worth every penny for safety.' , likes: [], commentCount: 0, isPinned: false },
    { authorId: clientUser.id, authorName: 'Demo Client', authorRole: 'client', category: 'general', title: 'What\'s a fair price for AC installation?', body: 'Getting quotes for a new central AC unit (3-ton). One quote came in at $4,200 installed and another at $6,800. That seems like a huge range. What should I expect to pay? Is there a way to know if I\'m getting ripped off?', likes: [proUsers[0].id, proUsers[2].id], commentCount: 2, isPinned: false },
    { authorId: proUsers[4].id, authorName: 'Aisha King', authorRole: 'pro', category: 'showcase', title: 'Before & After: Backyard Transformation', body: 'Just completed a full backyard makeover. The client had an overgrown lot with drainage issues. We installed French drains, reseeded the lawn, added a stone pathway, and planted native plants. Total project took 4 days.', likes: [clientUser.id, proUsers[0].id, proUsers[1].id], commentCount: 1, isPinned: false },
    { authorId: clientUser.id, authorName: 'Demo Client', authorRole: 'client', category: 'disputes', title: 'Pro didn\'t finish the job and won\'t respond', body: 'I hired a handyman (not through Punchlistings) who took a $300 deposit and never came back. He\'s not responding to calls or texts. What are my options here?', likes: [], commentCount: 1, isPinned: false }
  ];
  const forumDocs = forumPosts.map((p, i) => ({ id: uuidv4(), ...p, createdAt: new Date(Date.now() - (forumPosts.length - i) * 86400000 * 2) }));
  await db.collection('forum_posts').insertMany(forumDocs);

  // Forum comments
  await db.collection('forum_comments').insertMany([
    { id: uuidv4(), postId: forumDocs[0].id, authorId: clientUser.id, authorName: 'Demo Client', text: 'This is super helpful! Just flushed mine for the first time. It\'s been 5 years...', likes: [], createdAt: new Date(Date.now() - 86400000) },
    { id: uuidv4(), postId: forumDocs[2].id, authorId: proUsers[2].id, authorName: 'Tomas Reyes', text: 'The range makes sense — it depends a lot on brand (Trane vs Carrier vs budget brands), refrigerant type (R-410A vs R-32), and ductwork condition. $4,200 could be a budget unit or a stripped-down quote. Ask both contractors for a full spec sheet.', likes: [], createdAt: new Date(Date.now() - 3 * 86400000) },
    { id: uuidv4(), postId: forumDocs[2].id, authorId: proUsers[0].id, authorName: 'Marcus Atlas', text: 'Also make sure both quotes include labor, the thermostat, permits, and refrigerant. Sometimes low quotes exclude those to look competitive.', likes: [], createdAt: new Date(Date.now() - 2 * 86400000) },
    { id: uuidv4(), postId: forumDocs[3].id, authorId: clientUser.id, authorName: 'Demo Client', text: 'Incredible transformation! How long does a lawn overseeding typically take to fill in?', likes: [], createdAt: new Date(Date.now() - 86400000) },
    { id: uuidv4(), postId: forumDocs[4].id, authorId: proUsers[0].id, authorName: 'Marcus Atlas', text: 'Sorry to hear that. File a complaint with your state\'s Contractor Licensing Board. You can also contest the charge with your bank if you paid by card.', likes: [], createdAt: new Date(Date.now() - 86400000) }
  ]);

  // Notifications for client
  await db.collection('notifications').deleteMany({});
  await db.collection('notifications').insertMany([
    { id: uuidv4(), userId: clientUser.id, type: 'message', title: 'New message from Marcus Atlas', body: 'See you then! I will bring all the parts.', link: `/chat?room=${room1.id}`, read: false, createdAt: new Date(Date.now() - 3600000) },
    { id: uuidv4(), userId: clientUser.id, type: 'appointment', title: 'Appointment confirmed', body: 'Your plumbing appointment on Saturday 8AM is confirmed with Atlas Plumbing Co.', link: '/client/dashboard?tab=appointments', read: false, createdAt: new Date(Date.now() - 7200000) },
    { id: uuidv4(), userId: proUsers[0].id, type: 'lead_new', title: 'New lead in your area', body: 'Jamie L. needs plumbing near 30308', link: '/pro/dashboard?tab=leads', read: false, createdAt: new Date(Date.now() - 10800000) },
    { id: uuidv4(), userId: proUsers[0].id, type: 'review', title: 'New 5-star review', body: 'Megan T. gave you 5 stars: "Marcus was on time..."', link: `/pro/${proProfiles[0].id}`, read: true, createdAt: new Date(Date.now() - 86400000) }
  ]);

  // Disputes sample
  await db.collection('disputes').deleteMany({});
  await db.collection('disputes').insertOne({
    id: uuidv4(), clientId: clientUser.id, proId: null, leadId: null,
    subject: 'Contractor abandoned mid-project',
    description: 'I hired someone from the platform and paid 50% upfront. They completed 2 days of work then stopped responding. The project is only 40% done.',
    status: 'open', resolution: '', createdAt: new Date(Date.now() - 3 * 86400000)
  });

  return { ok: true };
}

/**
 * lib/industries-data.js
 *
 * SINGLE SOURCE OF TRUTH for service Industries and Skills.
 * Imported by:
 *   - lib/seed.js                 (fresh installs)
 *   - app/api/migrate/route.js    (existing-DB migrations)
 *
 * NORMALISATION RULES
 *  - `slug` is the natural key — must be unique, kebab-case, ASCII only.
 *  - Each skill belongs to exactly ONE industry (via `industrySlug`).
 *  - Adding/renaming industries or skills is safe — migrations are slug-keyed
 *    and idempotent. Removing a slug requires an explicit migration step.
 *
 * Structure:
 *   INDUSTRIES                — top-level service industries (14 official)
 *   SKILLS                    — individual skills (132 official)
 *   SERVICE_TO_INDUSTRY_SLUG  — maps legacy `services[]` slugs → industry slug
 *                               (used to backfill `pro_profiles.industryId`)
 *   SERVICE_SKILLS            — maps legacy service slug → skill slugs
 *                               (used to backfill `pro_profiles.skillIds`)
 *   LEGACY_SKILL_SLUG_MAP     — old skill slug → new official skill slug
 *                               (used by `002_official_seed_v2` migration to
 *                               preserve existing pro skill assignments).
 */

/* ─── Industries ───────────────────────────────────────────────────────── */

export const INDUSTRIES = [
  { slug: 'home-improvement-repair',     name: 'Home Improvement & Repair',         icon: 'Hammer',     description: 'Contracting, handyman, remodels, roofing, fences and more', order: 1 },
  { slug: 'plumbing-electrical-hvac',    name: 'Plumbing, Electrical & HVAC',       icon: 'Wrench',     description: 'Plumbing, electrical, HVAC and smart-home systems',         order: 2 },
  { slug: 'lawn-care-landscaping',       name: 'Lawn Care & Landscaping',           icon: 'Trees',      description: 'Lawn care, landscaping, tree work and outdoor lighting',    order: 3 },
  { slug: 'cleaning-services',           name: 'Cleaning Services',                 icon: 'Sparkles',   description: 'Residential, commercial and post-construction cleaning',    order: 4 },
  { slug: 'moving-storage',              name: 'Moving & Storage',                  icon: 'Truck',      description: 'Local and long-distance moving, packing, junk removal',     order: 5 },
  { slug: 'home-services-specialty',     name: 'Home Services (Specialty)',         icon: 'Home',       description: 'Appliance repair, mounting, security, pest, insulation',    order: 6 },
  { slug: 'tech-digital-services',       name: 'Tech & Digital Services',           icon: 'Laptop',     description: 'Computer repair, IT, web, marketing, design',               order: 7 },
  { slug: 'events-creative-services',    name: 'Events & Creative Services',        icon: 'Camera',     description: 'Photography, video, DJ, planning, catering',                order: 8 },
  { slug: 'lessons-training',            name: 'Lessons & Training',                icon: 'GraduationCap', description: 'Tutoring, music, language, art and coaching',            order: 9 },
  { slug: 'wellness-personal-services',  name: 'Wellness & Personal Services',      icon: 'Heart',      description: 'Personal training, therapy, beauty and self-care',          order: 10 },
  { slug: 'automotive-services',         name: 'Automotive Services',               icon: 'Car',        description: 'Mobile repair, detailing, brakes, tires, audio',            order: 11 },
  { slug: 'pet-services',                name: 'Pet Services',                      icon: 'PawPrint',   description: 'Walking, sitting, training, grooming, boarding',            order: 12 },
  { slug: 'business-services',           name: 'Business Services',                 icon: 'Briefcase',  description: 'Accounting, legal, HR, consulting, notary',                 order: 13 },
  { slug: 'construction-trade-pro',      name: 'Construction & Trade-Specific (Pro-Level)', icon: 'HardHat', description: 'Concrete, masonry, excavation, structural, surveying', order: 14 },
];

/* ─── Skills (132) ─────────────────────────────────────────────────────── */

export const SKILLS = [
  // 1. Home Improvement & Repair (16)
  { slug: 'general-contracting',              name: 'General Contracting',                industrySlug: 'home-improvement-repair' },
  { slug: 'handyman-services',                name: 'Handyman Services',                  industrySlug: 'home-improvement-repair' },
  { slug: 'home-remodeling',                  name: 'Home Remodeling',                    industrySlug: 'home-improvement-repair' },
  { slug: 'flooring-installation',            name: 'Flooring Installation',              industrySlug: 'home-improvement-repair' },
  { slug: 'painting',                         name: 'Painting',                           industrySlug: 'home-improvement-repair' },
  { slug: 'carpentry',                        name: 'Carpentry',                          industrySlug: 'home-improvement-repair' },
  { slug: 'drywall-installation-repair',      name: 'Drywall Installation & Repair',      industrySlug: 'home-improvement-repair' },
  { slug: 'roofing-installation-repair',      name: 'Roofing Installation & Repair',      industrySlug: 'home-improvement-repair' },
  { slug: 'siding-installation',              name: 'Siding Installation',                industrySlug: 'home-improvement-repair' },
  { slug: 'window-installation-repair',       name: 'Window Installation & Repair',       industrySlug: 'home-improvement-repair' },
  { slug: 'door-installation-repair',         name: 'Door Installation & Repair',         industrySlug: 'home-improvement-repair' },
  { slug: 'fence-gate-installation',          name: 'Fence & Gate Installation',          industrySlug: 'home-improvement-repair' },
  { slug: 'deck-porch-building',              name: 'Deck & Porch Building',              industrySlug: 'home-improvement-repair' },
  { slug: 'cabinet-installation-refinishing', name: 'Cabinet Installation & Refinishing', industrySlug: 'home-improvement-repair' },
  { slug: 'countertop-installation',          name: 'Countertop Installation',            industrySlug: 'home-improvement-repair' },
  { slug: 'garage-door-repair',               name: 'Garage Door Repair',                 industrySlug: 'home-improvement-repair' },

  // 2. Plumbing, Electrical & HVAC (15)
  { slug: 'plumbing-repair-installation',     name: 'Plumbing Repair & Installation',     industrySlug: 'plumbing-electrical-hvac' },
  { slug: 'water-heater-installation-repair', name: 'Water Heater Installation/Repair',   industrySlug: 'plumbing-electrical-hvac' },
  { slug: 'drain-cleaning',                   name: 'Drain Cleaning',                     industrySlug: 'plumbing-electrical-hvac' },
  { slug: 'leak-detection',                   name: 'Leak Detection',                     industrySlug: 'plumbing-electrical-hvac' },
  { slug: 'sewer-services',                   name: 'Sewer Services',                     industrySlug: 'plumbing-electrical-hvac' },
  { slug: 'electrical-wiring-rewiring',       name: 'Electrical Wiring & Rewiring',       industrySlug: 'plumbing-electrical-hvac' },
  { slug: 'lighting-installation',            name: 'Lighting Installation',              industrySlug: 'plumbing-electrical-hvac' },
  { slug: 'panel-upgrades',                   name: 'Panel Upgrades',                     industrySlug: 'plumbing-electrical-hvac' },
  { slug: 'ev-charger-installation',          name: 'EV Charger Installation',            industrySlug: 'plumbing-electrical-hvac' },
  { slug: 'smart-home-systems',               name: 'Smart Home Systems',                 industrySlug: 'plumbing-electrical-hvac' },
  { slug: 'hvac-installation',                name: 'HVAC Installation',                  industrySlug: 'plumbing-electrical-hvac' },
  { slug: 'furnace-repair',                   name: 'Furnace Repair',                     industrySlug: 'plumbing-electrical-hvac' },
  { slug: 'ac-repair-installation',           name: 'AC Repair & Installation',           industrySlug: 'plumbing-electrical-hvac' },
  { slug: 'duct-cleaning',                    name: 'Duct Cleaning',                      industrySlug: 'plumbing-electrical-hvac' },
  { slug: 'thermostat-installation',          name: 'Thermostat Installation',            industrySlug: 'plumbing-electrical-hvac' },

  // 3. Lawn Care & Landscaping (11)
  { slug: 'lawn-mowing-maintenance',          name: 'Lawn Mowing & Maintenance',          industrySlug: 'lawn-care-landscaping' },
  { slug: 'landscaping-design',               name: 'Landscaping Design',                 industrySlug: 'lawn-care-landscaping' },
  { slug: 'tree-trimming-removal',            name: 'Tree Trimming & Removal',            industrySlug: 'lawn-care-landscaping' },
  { slug: 'stump-grinding',                   name: 'Stump Grinding',                     industrySlug: 'lawn-care-landscaping' },
  { slug: 'irrigation-sprinkler-systems',     name: 'Irrigation & Sprinkler Systems',     industrySlug: 'lawn-care-landscaping' },
  { slug: 'sod-installation',                 name: 'Sod Installation',                   industrySlug: 'lawn-care-landscaping' },
  { slug: 'artificial-turf-installation',     name: 'Artificial Turf Installation',       industrySlug: 'lawn-care-landscaping' },
  { slug: 'mulching-yard-cleanup',            name: 'Mulching & Yard Cleanup',            industrySlug: 'lawn-care-landscaping' },
  { slug: 'garden-design',                    name: 'Garden Design',                      industrySlug: 'lawn-care-landscaping' },
  { slug: 'hardscaping',                      name: 'Hardscaping',                        industrySlug: 'lawn-care-landscaping' },
  { slug: 'outdoor-lighting',                 name: 'Outdoor Lighting',                   industrySlug: 'lawn-care-landscaping' },

  // 4. Cleaning Services (10)
  { slug: 'house-cleaning',                   name: 'House Cleaning',                     industrySlug: 'cleaning-services' },
  { slug: 'deep-cleaning',                    name: 'Deep Cleaning',                      industrySlug: 'cleaning-services' },
  { slug: 'move-in-move-out-cleaning',        name: 'Move-In / Move-Out Cleaning',        industrySlug: 'cleaning-services' },
  { slug: 'office-cleaning',                  name: 'Office Cleaning',                    industrySlug: 'cleaning-services' },
  { slug: 'carpet-cleaning',                  name: 'Carpet Cleaning',                    industrySlug: 'cleaning-services' },
  { slug: 'upholstery-cleaning',              name: 'Upholstery Cleaning',                industrySlug: 'cleaning-services' },
  { slug: 'window-cleaning',                  name: 'Window Cleaning',                    industrySlug: 'cleaning-services' },
  { slug: 'pressure-washing',                 name: 'Pressure Washing',                   industrySlug: 'cleaning-services' },
  { slug: 'post-construction-cleaning',       name: 'Post-Construction Cleaning',         industrySlug: 'cleaning-services' },
  { slug: 'airbnb-rental-turnover-cleaning',  name: 'Airbnb / Rental Turnover Cleaning',  industrySlug: 'cleaning-services' },

  // 5. Moving & Storage (8)
  { slug: 'local-moving',                     name: 'Local Moving',                       industrySlug: 'moving-storage' },
  { slug: 'long-distance-moving',             name: 'Long Distance Moving',               industrySlug: 'moving-storage' },
  { slug: 'packing-unpacking',                name: 'Packing & Unpacking',                industrySlug: 'moving-storage' },
  { slug: 'furniture-assembly-disassembly',   name: 'Furniture Assembly/Disassembly',     industrySlug: 'moving-storage' },
  { slug: 'junk-removal',                     name: 'Junk Removal',                       industrySlug: 'moving-storage' },
  { slug: 'storage-services',                 name: 'Storage Services',                   industrySlug: 'moving-storage' },
  { slug: 'piano-moving',                     name: 'Piano Moving',                       industrySlug: 'moving-storage' },
  { slug: 'appliance-moving',                 name: 'Appliance Moving',                   industrySlug: 'moving-storage' },

  // 6. Home Services (Specialty) (8)
  { slug: 'appliance-repair',                 name: 'Appliance Repair',                   industrySlug: 'home-services-specialty' },
  { slug: 'tv-mounting',                      name: 'TV Mounting',                        industrySlug: 'home-services-specialty' },
  { slug: 'home-theater-installation',        name: 'Home Theater Installation',          industrySlug: 'home-services-specialty' },
  { slug: 'security-system-installation',     name: 'Security System Installation',       industrySlug: 'home-services-specialty' },
  { slug: 'locksmith-services',               name: 'Locksmith Services',                 industrySlug: 'home-services-specialty' },
  { slug: 'pest-control',                     name: 'Pest Control',                       industrySlug: 'home-services-specialty' },
  { slug: 'insulation-installation',          name: 'Insulation Installation',            industrySlug: 'home-services-specialty' },
  { slug: 'fireplace-chimney-services',       name: 'Fireplace & Chimney Services',       industrySlug: 'home-services-specialty' },

  // 7. Tech & Digital Services (12)
  { slug: 'computer-repair',                  name: 'Computer Repair',                    industrySlug: 'tech-digital-services' },
  { slug: 'it-support',                       name: 'IT Support',                         industrySlug: 'tech-digital-services' },
  { slug: 'network-setup',                    name: 'Network Setup',                      industrySlug: 'tech-digital-services' },
  { slug: 'data-recovery',                    name: 'Data Recovery',                      industrySlug: 'tech-digital-services' },
  { slug: 'web-design',                       name: 'Web Design',                         industrySlug: 'tech-digital-services' },
  { slug: 'web-development',                  name: 'Web Development',                    industrySlug: 'tech-digital-services' },
  { slug: 'mobile-app-development',           name: 'Mobile App Development',             industrySlug: 'tech-digital-services' },
  { slug: 'ux-ui-design',                     name: 'UX/UI Design',                       industrySlug: 'tech-digital-services' },
  { slug: 'seo-services',                     name: 'SEO Services',                       industrySlug: 'tech-digital-services' },
  { slug: 'digital-marketing',                name: 'Digital Marketing',                  industrySlug: 'tech-digital-services' },
  { slug: 'social-media-management',          name: 'Social Media Management',            industrySlug: 'tech-digital-services' },
  { slug: 'graphic-design',                   name: 'Graphic Design',                     industrySlug: 'tech-digital-services' },

  // 8. Events & Creative Services (10)
  { slug: 'photography',                      name: 'Photography',                        industrySlug: 'events-creative-services' },
  { slug: 'videography',                      name: 'Videography',                        industrySlug: 'events-creative-services' },
  { slug: 'dj-services',                      name: 'DJ Services',                        industrySlug: 'events-creative-services' },
  { slug: 'live-music-bands',                 name: 'Live Music / Bands',                 industrySlug: 'events-creative-services' },
  { slug: 'event-planning',                   name: 'Event Planning',                     industrySlug: 'events-creative-services' },
  { slug: 'wedding-planning',                 name: 'Wedding Planning',                   industrySlug: 'events-creative-services' },
  { slug: 'catering',                         name: 'Catering',                           industrySlug: 'events-creative-services' },
  { slug: 'bartending',                       name: 'Bartending',                         industrySlug: 'events-creative-services' },
  { slug: 'photo-booth-rental',               name: 'Photo Booth Rental',                 industrySlug: 'events-creative-services' },
  { slug: 'event-decorating',                 name: 'Event Decorating',                   industrySlug: 'events-creative-services' },

  // 9. Lessons & Training (9)
  { slug: 'academic-tutoring',                name: 'Academic Tutoring',                  industrySlug: 'lessons-training' },
  { slug: 'test-prep',                        name: 'Test Prep',                          industrySlug: 'lessons-training' },
  { slug: 'language-lessons',                 name: 'Language Lessons',                   industrySlug: 'lessons-training' },
  { slug: 'music-lessons',                    name: 'Music Lessons',                      industrySlug: 'lessons-training' },
  { slug: 'dance-lessons',                    name: 'Dance Lessons',                      industrySlug: 'lessons-training' },
  { slug: 'art-lessons',                      name: 'Art Lessons',                        industrySlug: 'lessons-training' },
  { slug: 'coding-lessons',                   name: 'Coding Lessons',                     industrySlug: 'lessons-training' },
  { slug: 'business-coaching',                name: 'Business Coaching',                  industrySlug: 'lessons-training' },
  { slug: 'career-coaching',                  name: 'Career Coaching',                    industrySlug: 'lessons-training' },

  // 10. Wellness & Personal Services (9)
  { slug: 'personal-training',                name: 'Personal Training',                  industrySlug: 'wellness-personal-services' },
  { slug: 'yoga-instruction',                 name: 'Yoga Instruction',                   industrySlug: 'wellness-personal-services' },
  { slug: 'massage-therapy',                  name: 'Massage Therapy',                    industrySlug: 'wellness-personal-services' },
  { slug: 'nutrition-coaching',               name: 'Nutrition Coaching',                 industrySlug: 'wellness-personal-services' },
  { slug: 'life-coaching',                    name: 'Life Coaching',                      industrySlug: 'wellness-personal-services' },
  { slug: 'therapy-counseling',               name: 'Therapy / Counseling',               industrySlug: 'wellness-personal-services' },
  { slug: 'hair-styling',                     name: 'Hair Styling',                       industrySlug: 'wellness-personal-services' },
  { slug: 'makeup-services',                  name: 'Makeup Services',                    industrySlug: 'wellness-personal-services' },
  { slug: 'nail-services',                    name: 'Nail Services',                      industrySlug: 'wellness-personal-services' },

  // 11. Automotive Services (6)
  { slug: 'mobile-auto-repair',               name: 'Mobile Auto Repair',                 industrySlug: 'automotive-services' },
  { slug: 'car-detailing',                    name: 'Car Detailing',                      industrySlug: 'automotive-services' },
  { slug: 'oil-changes',                      name: 'Oil Changes',                        industrySlug: 'automotive-services' },
  { slug: 'brake-repair',                     name: 'Brake Repair',                       industrySlug: 'automotive-services' },
  { slug: 'tire-installation',                name: 'Tire Installation',                  industrySlug: 'automotive-services' },
  { slug: 'car-audio-installation',           name: 'Car Audio Installation',             industrySlug: 'automotive-services' },

  // 12. Pet Services (5)
  { slug: 'dog-walking',                      name: 'Dog Walking',                        industrySlug: 'pet-services' },
  { slug: 'pet-sitting',                      name: 'Pet Sitting',                        industrySlug: 'pet-services' },
  { slug: 'dog-training',                     name: 'Dog Training',                       industrySlug: 'pet-services' },
  { slug: 'grooming',                         name: 'Grooming',                           industrySlug: 'pet-services' },
  { slug: 'pet-boarding',                     name: 'Pet Boarding',                       industrySlug: 'pet-services' },

  // 13. Business Services (7)
  { slug: 'accounting',                       name: 'Accounting',                         industrySlug: 'business-services' },
  { slug: 'bookkeeping',                      name: 'Bookkeeping',                        industrySlug: 'business-services' },
  { slug: 'tax-preparation',                  name: 'Tax Preparation',                    industrySlug: 'business-services' },
  { slug: 'legal-services',                   name: 'Legal Services',                     industrySlug: 'business-services' },
  { slug: 'hr-consulting',                    name: 'HR Consulting',                      industrySlug: 'business-services' },
  { slug: 'business-consulting',              name: 'Business Consulting',                industrySlug: 'business-services' },
  { slug: 'notary-services',                  name: 'Notary Services',                    industrySlug: 'business-services' },

  // 14. Construction & Trade-Specific (Pro-Level) (6)
  { slug: 'concrete-work',                    name: 'Concrete Work',                      industrySlug: 'construction-trade-pro' },
  { slug: 'masonry',                          name: 'Masonry',                            industrySlug: 'construction-trade-pro' },
  { slug: 'excavation',                       name: 'Excavation',                         industrySlug: 'construction-trade-pro' },
  { slug: 'demolition',                       name: 'Demolition',                         industrySlug: 'construction-trade-pro' },
  { slug: 'structural-engineering',           name: 'Structural Engineering',             industrySlug: 'construction-trade-pro' },
  { slug: 'surveying',                        name: 'Surveying',                          industrySlug: 'construction-trade-pro' },
];

/* ─── Legacy compatibility maps ────────────────────────────────────────── */

/**
 * Maps `pro_profiles.services[]` slugs (the legacy /api/services list)
 * to the new official industry slug.
 * Used by both seed and the v2 migration to backfill `industryId`.
 */
export const SERVICE_TO_INDUSTRY_SLUG = {
  plumbing:   'plumbing-electrical-hvac',
  electrical: 'plumbing-electrical-hvac',
  hvac:       'plumbing-electrical-hvac',
  pest:       'home-services-specialty',
  roofing:    'home-improvement-repair',
  flooring:   'home-improvement-repair',
  lawn:       'lawn-care-landscaping',
  kitchen:    'home-improvement-repair',
  bathroom:   'home-improvement-repair',
  painting:   'home-improvement-repair',
  cleaning:   'cleaning-services',
  handyman:   'home-improvement-repair',
};

/**
 * Maps `services[]` slug → default skill slugs (in the new official set)
 * to assign during seed/migration backfill.
 */
export const SERVICE_SKILLS = {
  plumbing:   ['plumbing-repair-installation', 'drain-cleaning', 'water-heater-installation-repair', 'leak-detection'],
  electrical: ['electrical-wiring-rewiring', 'panel-upgrades', 'lighting-installation'],
  hvac:       ['hvac-installation', 'ac-repair-installation', 'duct-cleaning', 'thermostat-installation'],
  pest:       ['pest-control'],
  roofing:    ['roofing-installation-repair', 'siding-installation'],
  flooring:   ['flooring-installation'],
  lawn:       ['lawn-mowing-maintenance', 'tree-trimming-removal', 'sod-installation', 'landscaping-design'],
  kitchen:    ['cabinet-installation-refinishing', 'countertop-installation', 'home-remodeling'],
  bathroom:   ['home-remodeling', 'plumbing-repair-installation'],
  painting:   ['painting'],
  cleaning:   ['house-cleaning', 'deep-cleaning', 'move-in-move-out-cleaning'],
  handyman:   ['handyman-services', 'drywall-installation-repair', 'door-installation-repair', 'fence-gate-installation', 'deck-porch-building'],
};

/**
 * Maps legacy (pre-v2) skill slugs to their replacement in the official set.
 * Used by migration `002_official_seed_v2` so existing pro skill assignments
 * survive the schema reset wherever the meaning maps cleanly.
 * Anything not listed here is dropped.
 */
export const LEGACY_SKILL_SLUG_MAP = {
  // pre-v2 → v2
  'pipe-repair':                       'plumbing-repair-installation',
  'fixture-installation':              'plumbing-repair-installation',
  'water-heater-service':              'water-heater-installation-repair',
  'drain-cleaning':                    'drain-cleaning',
  'panel-upgrade':                     'panel-upgrades',
  'outlet-installation':               'electrical-wiring-rewiring',
  'lighting-installation':             'lighting-installation',
  'ev-charger-installation':           'ev-charger-installation',
  'ac-installation':                   'ac-repair-installation',
  'heating-repair':                    'furnace-repair',
  'duct-cleaning':                     'duct-cleaning',
  'thermostat-installation':           'thermostat-installation',
  'termite-treatment':                 'pest-control',
  'rodent-control':                    'pest-control',
  'general-pest-control':              'pest-control',
  'shingle-replacement':               'roofing-installation-repair',
  'roof-inspection':                   'roofing-installation-repair',
  'gutter-installation':               'roofing-installation-repair',
  'flashing-repair':                   'roofing-installation-repair',
  'hardwood-installation':             'flooring-installation',
  'tile-work':                         'flooring-installation',
  'lvp-installation':                  'flooring-installation',
  'floor-refinishing':                 'flooring-installation',
  'lawn-mowing':                       'lawn-mowing-maintenance',
  'tree-trimming':                     'tree-trimming-removal',
  'sod-installation':                  'sod-installation',
  'irrigation-system':                 'irrigation-sprinkler-systems',
  'landscape-design':                  'landscaping-design',
  'cabinet-installation':              'cabinet-installation-refinishing',
  'countertop-installation':           'countertop-installation',
  'kitchen-tiling':                    'flooring-installation',
  'shower-installation':               'plumbing-repair-installation',
  'vanity-replacement':                'home-remodeling',
  'bathroom-tiling':                   'flooring-installation',
  'interior-painting':                 'painting',
  'exterior-painting':                 'painting',
  'pressure-washing':                  'pressure-washing',
  'deep-cleaning':                     'deep-cleaning',
  'move-out-cleaning':                 'move-in-move-out-cleaning',
  'regular-maintenance-cleaning':      'house-cleaning',
  'drywall-repair':                    'drywall-installation-repair',
  'door-installation':                 'door-installation-repair',
  'furniture-assembly':                'furniture-assembly-disassembly',
  'deck-repair':                       'deck-porch-building',
  'caulking-sealing':                  'handyman-services',
};

/**
 * Maps legacy (pre-v2) industry slugs → new official industry slugs.
 * Used by migration `002_official_seed_v2`.
 */
export const LEGACY_INDUSTRY_SLUG_MAP = {
  'home-systems':         'plumbing-electrical-hvac',
  'exterior-structure':   'home-improvement-repair',
  'outdoor-landscaping':  'lawn-care-landscaping',
  'interior-renovation':  'home-improvement-repair',
  'general-services':     'home-improvement-repair',
};

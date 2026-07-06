/**
 * lib/categories-data.js
 *
 * SINGLE SOURCE OF TRUTH for service Categories and Skills.
 * Imported by:
 *   - lib/seed.js                 (fresh installs)
 *   - app/api/migrate/route.js    (existing-DB migrations)
 *
 * NORMALISATION RULES
 *  - `slug` is the natural key — must be unique, kebab-case, ASCII only.
 *  - Each skill belongs to exactly ONE category (via `categorySlug`).
 *  - Adding/renaming categories or skills is safe — migrations are slug-keyed
 *    and idempotent. Removing a slug requires an explicit migration step.
 *
 * Structure:
 *   CATEGORIES                — top-level service categories (14 official)
 *   SKILLS                    — individual skills (132 official)
 *   SERVICE_TO_CATEGORY_SLUG  — maps legacy `services[]` slugs → category slug
 *                               (used to backfill `pro_profiles.categoryId`)
 *   SERVICE_SKILLS            — maps legacy service slug → skill slugs
 *                               (used to backfill `pro_profiles.skillIds`)
 *   LEGACY_SKILL_SLUG_MAP     — old skill slug → new official skill slug
 *                               (used by `002_official_seed_v2` migration to
 *                               preserve existing pro skill assignments).
 */

/* ─── Categories ───────────────────────────────────────────────────────── */

export const CATEGORIES = [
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
  { slug: 'general-contracting',              name: 'General Contracting',                categorySlug: 'home-improvement-repair' },
  { slug: 'handyman-services',                name: 'Handyman Services',                  categorySlug: 'home-improvement-repair' },
  { slug: 'home-remodeling',                  name: 'Home Remodeling',                    categorySlug: 'home-improvement-repair' },
  { slug: 'flooring-installation',            name: 'Flooring Installation',              categorySlug: 'home-improvement-repair' },
  { slug: 'painting',                         name: 'Painting',                           categorySlug: 'home-improvement-repair' },
  { slug: 'carpentry',                        name: 'Carpentry',                          categorySlug: 'home-improvement-repair' },
  { slug: 'drywall-installation-repair',      name: 'Drywall Installation & Repair',      categorySlug: 'home-improvement-repair' },
  { slug: 'roofing-installation-repair',      name: 'Roofing Installation & Repair',      categorySlug: 'home-improvement-repair' },
  { slug: 'siding-installation',              name: 'Siding Installation',                categorySlug: 'home-improvement-repair' },
  { slug: 'window-installation-repair',       name: 'Window Installation & Repair',       categorySlug: 'home-improvement-repair' },
  { slug: 'door-installation-repair',         name: 'Door Installation & Repair',         categorySlug: 'home-improvement-repair' },
  { slug: 'fence-gate-installation',          name: 'Fence & Gate Installation',          categorySlug: 'home-improvement-repair' },
  { slug: 'deck-porch-building',              name: 'Deck & Porch Building',              categorySlug: 'home-improvement-repair' },
  { slug: 'cabinet-installation-refinishing', name: 'Cabinet Installation & Refinishing', categorySlug: 'home-improvement-repair' },
  { slug: 'countertop-installation',          name: 'Countertop Installation',            categorySlug: 'home-improvement-repair' },
  { slug: 'garage-door-repair',               name: 'Garage Door Repair',                 categorySlug: 'home-improvement-repair' },

  // 2. Plumbing, Electrical & HVAC (15)
  { slug: 'plumbing-repair-installation',     name: 'Plumbing Repair & Installation',     categorySlug: 'plumbing-electrical-hvac' },
  { slug: 'water-heater-installation-repair', name: 'Water Heater Installation/Repair',   categorySlug: 'plumbing-electrical-hvac' },
  { slug: 'drain-cleaning',                   name: 'Drain Cleaning',                     categorySlug: 'plumbing-electrical-hvac' },
  { slug: 'leak-detection',                   name: 'Leak Detection',                     categorySlug: 'plumbing-electrical-hvac' },
  { slug: 'sewer-services',                   name: 'Sewer Services',                     categorySlug: 'plumbing-electrical-hvac' },
  { slug: 'electrical-wiring-rewiring',       name: 'Electrical Wiring & Rewiring',       categorySlug: 'plumbing-electrical-hvac' },
  { slug: 'lighting-installation',            name: 'Lighting Installation',              categorySlug: 'plumbing-electrical-hvac' },
  { slug: 'panel-upgrades',                   name: 'Panel Upgrades',                     categorySlug: 'plumbing-electrical-hvac' },
  { slug: 'ev-charger-installation',          name: 'EV Charger Installation',            categorySlug: 'plumbing-electrical-hvac' },
  { slug: 'smart-home-systems',               name: 'Smart Home Systems',                 categorySlug: 'plumbing-electrical-hvac' },
  { slug: 'hvac-installation',                name: 'HVAC Installation',                  categorySlug: 'plumbing-electrical-hvac' },
  { slug: 'furnace-repair',                   name: 'Furnace Repair',                     categorySlug: 'plumbing-electrical-hvac' },
  { slug: 'ac-repair-installation',           name: 'AC Repair & Installation',           categorySlug: 'plumbing-electrical-hvac' },
  { slug: 'duct-cleaning',                    name: 'Duct Cleaning',                      categorySlug: 'plumbing-electrical-hvac' },
  { slug: 'thermostat-installation',          name: 'Thermostat Installation',            categorySlug: 'plumbing-electrical-hvac' },

  // 3. Lawn Care & Landscaping (11)
  { slug: 'lawn-mowing-maintenance',          name: 'Lawn Mowing & Maintenance',          categorySlug: 'lawn-care-landscaping' },
  { slug: 'landscaping-design',               name: 'Landscaping Design',                 categorySlug: 'lawn-care-landscaping' },
  { slug: 'tree-trimming-removal',            name: 'Tree Trimming & Removal',            categorySlug: 'lawn-care-landscaping' },
  { slug: 'stump-grinding',                   name: 'Stump Grinding',                     categorySlug: 'lawn-care-landscaping' },
  { slug: 'irrigation-sprinkler-systems',     name: 'Irrigation & Sprinkler Systems',     categorySlug: 'lawn-care-landscaping' },
  { slug: 'sod-installation',                 name: 'Sod Installation',                   categorySlug: 'lawn-care-landscaping' },
  { slug: 'artificial-turf-installation',     name: 'Artificial Turf Installation',       categorySlug: 'lawn-care-landscaping' },
  { slug: 'mulching-yard-cleanup',            name: 'Mulching & Yard Cleanup',            categorySlug: 'lawn-care-landscaping' },
  { slug: 'garden-design',                    name: 'Garden Design',                      categorySlug: 'lawn-care-landscaping' },
  { slug: 'hardscaping',                      name: 'Hardscaping',                        categorySlug: 'lawn-care-landscaping' },
  { slug: 'outdoor-lighting',                 name: 'Outdoor Lighting',                   categorySlug: 'lawn-care-landscaping' },

  // 4. Cleaning Services (10)
  { slug: 'house-cleaning',                   name: 'House Cleaning',                     categorySlug: 'cleaning-services' },
  { slug: 'deep-cleaning',                    name: 'Deep Cleaning',                      categorySlug: 'cleaning-services' },
  { slug: 'move-in-move-out-cleaning',        name: 'Move-In / Move-Out Cleaning',        categorySlug: 'cleaning-services' },
  { slug: 'office-cleaning',                  name: 'Office Cleaning',                    categorySlug: 'cleaning-services' },
  { slug: 'carpet-cleaning',                  name: 'Carpet Cleaning',                    categorySlug: 'cleaning-services' },
  { slug: 'upholstery-cleaning',              name: 'Upholstery Cleaning',                categorySlug: 'cleaning-services' },
  { slug: 'window-cleaning',                  name: 'Window Cleaning',                    categorySlug: 'cleaning-services' },
  { slug: 'pressure-washing',                 name: 'Pressure Washing',                   categorySlug: 'cleaning-services' },
  { slug: 'post-construction-cleaning',       name: 'Post-Construction Cleaning',         categorySlug: 'cleaning-services' },
  { slug: 'airbnb-rental-turnover-cleaning',  name: 'Airbnb / Rental Turnover Cleaning',  categorySlug: 'cleaning-services' },

  // 5. Moving & Storage (8)
  { slug: 'local-moving',                     name: 'Local Moving',                       categorySlug: 'moving-storage' },
  { slug: 'long-distance-moving',             name: 'Long Distance Moving',               categorySlug: 'moving-storage' },
  { slug: 'packing-unpacking',                name: 'Packing & Unpacking',                categorySlug: 'moving-storage' },
  { slug: 'furniture-assembly-disassembly',   name: 'Furniture Assembly/Disassembly',     categorySlug: 'moving-storage' },
  { slug: 'junk-removal',                     name: 'Junk Removal',                       categorySlug: 'moving-storage' },
  { slug: 'storage-services',                 name: 'Storage Services',                   categorySlug: 'moving-storage' },
  { slug: 'piano-moving',                     name: 'Piano Moving',                       categorySlug: 'moving-storage' },
  { slug: 'appliance-moving',                 name: 'Appliance Moving',                   categorySlug: 'moving-storage' },

  // 6. Home Services (Specialty) (8)
  { slug: 'appliance-repair',                 name: 'Appliance Repair',                   categorySlug: 'home-services-specialty' },
  { slug: 'tv-mounting',                      name: 'TV Mounting',                        categorySlug: 'home-services-specialty' },
  { slug: 'home-theater-installation',        name: 'Home Theater Installation',          categorySlug: 'home-services-specialty' },
  { slug: 'security-system-installation',     name: 'Security System Installation',       categorySlug: 'home-services-specialty' },
  { slug: 'locksmith-services',               name: 'Locksmith Services',                 categorySlug: 'home-services-specialty' },
  { slug: 'pest-control',                     name: 'Pest Control',                       categorySlug: 'home-services-specialty' },
  { slug: 'insulation-installation',          name: 'Insulation Installation',            categorySlug: 'home-services-specialty' },
  { slug: 'fireplace-chimney-services',       name: 'Fireplace & Chimney Services',       categorySlug: 'home-services-specialty' },

  // 7. Tech & Digital Services (12)
  { slug: 'computer-repair',                  name: 'Computer Repair',                    categorySlug: 'tech-digital-services' },
  { slug: 'it-support',                       name: 'IT Support',                         categorySlug: 'tech-digital-services' },
  { slug: 'network-setup',                    name: 'Network Setup',                      categorySlug: 'tech-digital-services' },
  { slug: 'data-recovery',                    name: 'Data Recovery',                      categorySlug: 'tech-digital-services' },
  { slug: 'web-design',                       name: 'Web Design',                         categorySlug: 'tech-digital-services' },
  { slug: 'web-development',                  name: 'Web Development',                    categorySlug: 'tech-digital-services' },
  { slug: 'mobile-app-development',           name: 'Mobile App Development',             categorySlug: 'tech-digital-services' },
  { slug: 'ux-ui-design',                     name: 'UX/UI Design',                       categorySlug: 'tech-digital-services' },
  { slug: 'seo-services',                     name: 'SEO Services',                       categorySlug: 'tech-digital-services' },
  { slug: 'digital-marketing',                name: 'Digital Marketing',                  categorySlug: 'tech-digital-services' },
  { slug: 'social-media-management',          name: 'Social Media Management',            categorySlug: 'tech-digital-services' },
  { slug: 'graphic-design',                   name: 'Graphic Design',                     categorySlug: 'tech-digital-services' },

  // 8. Events & Creative Services (10)
  { slug: 'photography',                      name: 'Photography',                        categorySlug: 'events-creative-services' },
  { slug: 'videography',                      name: 'Videography',                        categorySlug: 'events-creative-services' },
  { slug: 'dj-services',                      name: 'DJ Services',                        categorySlug: 'events-creative-services' },
  { slug: 'live-music-bands',                 name: 'Live Music / Bands',                 categorySlug: 'events-creative-services' },
  { slug: 'event-planning',                   name: 'Event Planning',                     categorySlug: 'events-creative-services' },
  { slug: 'wedding-planning',                 name: 'Wedding Planning',                   categorySlug: 'events-creative-services' },
  { slug: 'catering',                         name: 'Catering',                           categorySlug: 'events-creative-services' },
  { slug: 'bartending',                       name: 'Bartending',                         categorySlug: 'events-creative-services' },
  { slug: 'photo-booth-rental',               name: 'Photo Booth Rental',                 categorySlug: 'events-creative-services' },
  { slug: 'event-decorating',                 name: 'Event Decorating',                   categorySlug: 'events-creative-services' },

  // 9. Lessons & Training (9)
  { slug: 'academic-tutoring',                name: 'Academic Tutoring',                  categorySlug: 'lessons-training' },
  { slug: 'test-prep',                        name: 'Test Prep',                          categorySlug: 'lessons-training' },
  { slug: 'language-lessons',                 name: 'Language Lessons',                   categorySlug: 'lessons-training' },
  { slug: 'music-lessons',                    name: 'Music Lessons',                      categorySlug: 'lessons-training' },
  { slug: 'dance-lessons',                    name: 'Dance Lessons',                      categorySlug: 'lessons-training' },
  { slug: 'art-lessons',                      name: 'Art Lessons',                        categorySlug: 'lessons-training' },
  { slug: 'coding-lessons',                   name: 'Coding Lessons',                     categorySlug: 'lessons-training' },
  { slug: 'business-coaching',                name: 'Business Coaching',                  categorySlug: 'lessons-training' },
  { slug: 'career-coaching',                  name: 'Career Coaching',                    categorySlug: 'lessons-training' },

  // 10. Wellness & Personal Services (9)
  { slug: 'personal-training',                name: 'Personal Training',                  categorySlug: 'wellness-personal-services' },
  { slug: 'yoga-instruction',                 name: 'Yoga Instruction',                   categorySlug: 'wellness-personal-services' },
  { slug: 'massage-therapy',                  name: 'Massage Therapy',                    categorySlug: 'wellness-personal-services' },
  { slug: 'nutrition-coaching',               name: 'Nutrition Coaching',                 categorySlug: 'wellness-personal-services' },
  { slug: 'life-coaching',                    name: 'Life Coaching',                      categorySlug: 'wellness-personal-services' },
  { slug: 'therapy-counseling',               name: 'Therapy / Counseling',               categorySlug: 'wellness-personal-services' },
  { slug: 'hair-styling',                     name: 'Hair Styling',                       categorySlug: 'wellness-personal-services' },
  { slug: 'makeup-services',                  name: 'Makeup Services',                    categorySlug: 'wellness-personal-services' },
  { slug: 'nail-services',                    name: 'Nail Services',                      categorySlug: 'wellness-personal-services' },

  // 11. Automotive Services (6)
  { slug: 'mobile-auto-repair',               name: 'Mobile Auto Repair',                 categorySlug: 'automotive-services' },
  { slug: 'car-detailing',                    name: 'Car Detailing',                      categorySlug: 'automotive-services' },
  { slug: 'oil-changes',                      name: 'Oil Changes',                        categorySlug: 'automotive-services' },
  { slug: 'brake-repair',                     name: 'Brake Repair',                       categorySlug: 'automotive-services' },
  { slug: 'tire-installation',                name: 'Tire Installation',                  categorySlug: 'automotive-services' },
  { slug: 'car-audio-installation',           name: 'Car Audio Installation',             categorySlug: 'automotive-services' },

  // 12. Pet Services (5)
  { slug: 'dog-walking',                      name: 'Dog Walking',                        categorySlug: 'pet-services' },
  { slug: 'pet-sitting',                      name: 'Pet Sitting',                        categorySlug: 'pet-services' },
  { slug: 'dog-training',                     name: 'Dog Training',                       categorySlug: 'pet-services' },
  { slug: 'grooming',                         name: 'Grooming',                           categorySlug: 'pet-services' },
  { slug: 'pet-boarding',                     name: 'Pet Boarding',                       categorySlug: 'pet-services' },

  // 13. Business Services (7)
  { slug: 'accounting',                       name: 'Accounting',                         categorySlug: 'business-services' },
  { slug: 'bookkeeping',                      name: 'Bookkeeping',                        categorySlug: 'business-services' },
  { slug: 'tax-preparation',                  name: 'Tax Preparation',                    categorySlug: 'business-services' },
  { slug: 'legal-services',                   name: 'Legal Services',                     categorySlug: 'business-services' },
  { slug: 'hr-consulting',                    name: 'HR Consulting',                      categorySlug: 'business-services' },
  { slug: 'business-consulting',              name: 'Business Consulting',                categorySlug: 'business-services' },
  { slug: 'notary-services',                  name: 'Notary Services',                    categorySlug: 'business-services' },

  // 14. Construction & Trade-Specific (Pro-Level) (6)
  { slug: 'concrete-work',                    name: 'Concrete Work',                      categorySlug: 'construction-trade-pro' },
  { slug: 'masonry',                          name: 'Masonry',                            categorySlug: 'construction-trade-pro' },
  { slug: 'excavation',                       name: 'Excavation',                         categorySlug: 'construction-trade-pro' },
  { slug: 'demolition',                       name: 'Demolition',                         categorySlug: 'construction-trade-pro' },
  { slug: 'structural-engineering',           name: 'Structural Engineering',             categorySlug: 'construction-trade-pro' },
  { slug: 'surveying',                        name: 'Surveying',                          categorySlug: 'construction-trade-pro' },
];

/* ─── Legacy compatibility maps ────────────────────────────────────────── */

/**
 * Maps `pro_profiles.services[]` slugs (the legacy /api/services list)
 * to the new official category slug.
 * Used by both seed and the v2 migration to backfill `categoryId`.
 */
export const SERVICE_TO_CATEGORY_SLUG = {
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
 * Maps legacy (pre-v2) category slugs → new official category slugs.
 * Used by migration `002_official_seed_v2`.
 */
export const LEGACY_CATEGORY_SLUG_MAP = {
  'home-systems':         'plumbing-electrical-hvac',
  'exterior-structure':   'home-improvement-repair',
  'outdoor-landscaping':  'lawn-care-landscaping',
  'interior-renovation':  'home-improvement-repair',
  'general-services':     'home-improvement-repair',
};

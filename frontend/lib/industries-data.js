/**
 * lib/industries-data.js
 *
 * SINGLE SOURCE OF TRUTH for the Industry → Service → Skill taxonomy.
 * Imported by:
 *   - lib/seed.js                 (fresh installs)
 *   - lib/taxonomy.js             (idempotent importer / repository)
 *   - app/api/migrate/route.js    (existing-DB migrations)
 *
 * MODEL
 *   Industry  hasMany  Services
 *   Service   hasMany  Skills
 *   Skill     belongsTo Service (and, denormalised, to its Industry)
 *
 * NORMALISATION RULES
 *  - `slug` is the natural key — unique, kebab-case, ASCII only.
 *  - Slugs are generated with slugify(): lowercase, non-alphanumerics collapse
 *    to a single hyphen, edges trimmed. e.g.
 *      "Construction & Skilled Trades"  → construction-skilled-trades
 *      "General Contracting & Remodeling" → general-contracting-remodeling
 *      "HVAC Installation"              → hvac-installation
 *  - The importer is slug-keyed and idempotent — re-running never duplicates.
 *
 * Structure exported:
 *   TAXONOMY   — nested { industries, services, skills } parsed from RAW_TAXONOMY
 *   INDUSTRIES — flat industry rows  (slug, name, icon, description, order, ...)
 *   SERVICES   — flat service rows   (slug, name, industrySlug, icon, creditCost, description, ...)
 *   SKILLS     — flat skill rows     (slug, name, serviceSlug, industrySlug, searchableName, ...)
 *
 * Legacy compatibility exports (kept so the historical migrations in
 * app/api/migrate/route.js still import cleanly — superseded at runtime by the
 * final taxonomy migration): SERVICE_TO_INDUSTRY_SLUG, SERVICE_SKILLS,
 * LEGACY_INDUSTRY_SLUG_MAP, LEGACY_SKILL_SLUG_MAP.
 */

/* ─── Slug generation ──────────────────────────────────────────────────── */

export function slugify(str) {
  return String(str || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '') // strip accents
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')     // non-alphanumerics → hyphen
    .replace(/^-+|-+$/g, '');        // trim leading/trailing hyphens
}

/* ─── Raw import data (Industry: Service; Skill1, Skill2, ...) ──────────── */

export const RAW_TAXONOMY = `
Construction & Skilled Trades: Carpentry & Framing; Rough Framing, Finish Carpentry, Trim Installation, Molding Installation, Cabinet Installation, Door Installation, Window Installation, Deck Building, Deck Repair
Construction & Skilled Trades: Electrical; Residential Wiring, Commercial Electrical, Electrical Panel Upgrades, Electrical Panel Installation, Lighting Installation, Low Voltage Wiring, Smart Home Systems
Construction & Skilled Trades: Plumbing & Pipefitting; Plumbing Service, Plumbing Repair, Drain Cleaning, Water Heater Installation, Pipe Laying, Gas Line Installation
Construction & Skilled Trades: HVAC; HVAC Installation, HVAC Repair, HVAC Service, Refrigeration Systems, Ductwork Installation
Construction & Skilled Trades: General Contracting & Remodeling; Construction Labor, Project Management, Demolition, Drywall Installation, Drywall Finishing, Interior Painting, Exterior Painting
Construction & Skilled Trades: Masonry & Concrete; Concrete Pouring, Concrete Finishing, Bricklaying, Stone Masonry, Tile Installation, Paver Installation
Construction & Skilled Trades: Landscaping & Site Work; Irrigation Installation, Hardscaping, Grading, Excavation, Land Clearing
Construction & Skilled Trades: Roofing, Siding & Sheet Metal; Shingle Roofing, Flat Roofing, Vinyl Siding Installation, Wood Siding Installation, Fiber Cement Siding Installation, Gutter Installation, Downspout Installation
Construction & Skilled Trades: Specialty Trades; Welding, Metal Fabrication, Locksmithing, Elevator Installation, Elevator Repair, Hardwood Flooring Installation, Carpet Installation, VCT Flooring Installation, Insulation Installation
Construction & Skilled Trades: Industrial & Heavy Equipment; Crane Operation, Skid Steer Operation, Excavator Operation, Diesel Mechanics, Millwright Services
Manufacturing & Production: Automotive Assembly; Wire Harness Routing, Trim Clip Installation, Fluid Topping, Weatherstripping Installation, Decal Application
Manufacturing & Production: Heavy Machinery Manufacturing; Weld Grinding, Hose Clamping, Gauge Calibration, Structural Bolting, Safety Guard Installation
Manufacturing & Production: Electronics Manufacturing; Component Solder Rework, Chassis Assembly, Label Placement, Cable Bundling, Heat Sink Installation
Manufacturing & Production: Aviation Maintenance; Rivet Shaving, Panel Sealing, Control Cable Tensioning, Avionics Bracket Installation, Gasket Replacement
Logistics, Warehousing & Fleet Transport Facility Maintenance: Warehouse Facility Maintenance; Rack Anchoring, Line Striping, Guardrail Installation, Dock Leveler Maintenance, Safety Signage Installation
Logistics, Warehousing & Fleet Transport Facility Maintenance: Fleet & Truck Maintenance; Decal Removal, Light Bulb Replacement, Wiper Blade Installation, Fluid Replenishment, Tire Pressure Adjustment
Logistics, Warehousing & Fleet Transport Facility Maintenance: Shipyard & Marine Trades; Hull Scraping, Zinc Anode Replacement, Teak Sanding, Cleat Installation, Canvas Fastening, Propeller Polishing
Utilities, Energy & Infrastructure: Solar & Renewable Energy Installation; Solar Module Installation, Module Clamping, Conduit Fastening, Inverter Installation, Ground Wire Connection, Combiner Box Labeling
Utilities, Energy & Infrastructure: Telecom, Cable & Fiber; Cable Jack Termination, Wall Plate Installation, Conduit Installation, Drop Wire Anchoring, Router Installation
Utilities, Energy & Infrastructure: Power Line Maintenance; Insulator Cleaning, Cotter Pin Inspection, Guy Wire Tightening, Transformer Bracket Installation, Tree Limb Trimming
Utilities, Energy & Infrastructure: Water Treatment Operations; Valve Tagging, Filter Media Maintenance, Gauge Cleaning, Chemical Feed Line Bleeding, Pump Sealing
Field Service & Property Turnover: Appliance Installation; Appliance Installation, Appliance Leveling, Anti-Tip Bracket Installation, Water Line Connection, Trim Kit Installation
Field Service & Property Turnover: Commercial Cleaning & Turnover; Window Scraping, Protective Film Removal, Drywall Dust Removal, Grout Cleaning, Adhesive Removal
Pest Control & Mitigation: Pest Prevention; Bait Station Installation, Mesh Screen Installation, Caulk Sealing, Foam Injection, Vapor Barrier Installation
`.trim();

/* ─── Per-industry presentation metadata (icon + description) ───────────── */

const INDUSTRY_META = {
  'Construction & Skilled Trades': { icon: 'HardHat', description: 'Carpentry, electrical, plumbing, HVAC, masonry, roofing and other building trades' },
  'Manufacturing & Production': { icon: 'Factory', description: 'Automotive, machinery, electronics and aviation production lines' },
  'Logistics, Warehousing & Fleet Transport Facility Maintenance': { icon: 'Truck', description: 'Warehouse, fleet and marine facility upkeep and maintenance' },
  'Utilities, Energy & Infrastructure': { icon: 'Zap', description: 'Solar, telecom, power line and water treatment infrastructure' },
  'Field Service & Property Turnover': { icon: 'ClipboardCheck', description: 'Appliance installation and commercial cleaning & turnover' },
  'Pest Control & Mitigation': { icon: 'Bug', description: 'Preventive pest control and building exclusion work' },
};

/* ─── Per-service presentation metadata (icon, credit cost, description) ── */

const SERVICE_META = {
  'Carpentry & Framing': { icon: 'Hammer', creditCost: 6, description: 'Rough & finish carpentry, trim, cabinets, doors, windows and decks' },
  'Electrical': { icon: 'Zap', creditCost: 6, description: 'Residential & commercial wiring, panels, lighting and smart home' },
  'Plumbing & Pipefitting': { icon: 'Wrench', creditCost: 6, description: 'Plumbing installs, repairs, drains, water heaters and gas lines' },
  'HVAC': { icon: 'Wind', creditCost: 7, description: 'Heating, cooling, refrigeration and ductwork' },
  'General Contracting & Remodeling': { icon: 'HardHat', creditCost: 8, description: 'Construction labor, project management, drywall and painting' },
  'Masonry & Concrete': { icon: 'Blocks', creditCost: 7, description: 'Concrete, brick, stone, tile and paver work' },
  'Landscaping & Site Work': { icon: 'Trees', creditCost: 5, description: 'Irrigation, hardscaping, grading, excavation and clearing' },
  'Roofing, Siding & Sheet Metal': { icon: 'Home', creditCost: 8, description: 'Roofing, siding, gutters and downspouts' },
  'Specialty Trades': { icon: 'Cog', creditCost: 6, description: 'Welding, fabrication, locksmithing, elevators and flooring' },
  'Industrial & Heavy Equipment': { icon: 'Tractor', creditCost: 7, description: 'Crane, skid steer & excavator operation and heavy mechanics' },
  'Automotive Assembly': { icon: 'Car', creditCost: 5, description: 'Assembly-line automotive fitment and finishing' },
  'Heavy Machinery Manufacturing': { icon: 'Cog', creditCost: 6, description: 'Fabrication and assembly of heavy machinery' },
  'Electronics Manufacturing': { icon: 'CircuitBoard', creditCost: 5, description: 'Electronics assembly, solder rework and cabling' },
  'Aviation Maintenance': { icon: 'Plane', creditCost: 8, description: 'Aircraft maintenance, sealing and avionics fitment' },
  'Warehouse Facility Maintenance': { icon: 'Warehouse', creditCost: 5, description: 'Racking, striping, guardrails and dock equipment' },
  'Fleet & Truck Maintenance': { icon: 'Truck', creditCost: 5, description: 'Fleet upkeep, replacements and fluid service' },
  'Shipyard & Marine Trades': { icon: 'Anchor', creditCost: 6, description: 'Hull, deck and marine hardware work' },
  'Solar & Renewable Energy Installation': { icon: 'Sun', creditCost: 7, description: 'Solar module, inverter and conduit installation' },
  'Telecom, Cable & Fiber': { icon: 'Cable', creditCost: 5, description: 'Cabling, terminations and network hardware' },
  'Power Line Maintenance': { icon: 'Zap', creditCost: 7, description: 'Overhead line, insulator and transformer upkeep' },
  'Water Treatment Operations': { icon: 'Droplets', creditCost: 6, description: 'Valves, filters, gauges and pump maintenance' },
  'Appliance Installation': { icon: 'Refrigerator', creditCost: 4, description: 'Appliance install, leveling and utility hookups' },
  'Commercial Cleaning & Turnover': { icon: 'Sparkles', creditCost: 3, description: 'Post-construction cleanup and property turnover' },
  'Pest Prevention': { icon: 'Bug', creditCost: 4, description: 'Bait stations, sealing and building exclusion' },
};

/* ─── Parser ───────────────────────────────────────────────────────────── */

/**
 * Parse the "Industry: Service; Skill1, Skill2, ..." format into normalised,
 * cross-referenced rows. Handles industry/service names that themselves
 * contain commas (split only on the FIRST ":" and FIRST ";"). Guarantees
 * globally-unique service and skill slugs (suffixes on collision).
 */
export function parseTaxonomy(raw) {
  const lines = String(raw || '').split('\n').map((l) => l.trim()).filter(Boolean);

  const industryMap = new Map();          // slug → { name, slug, order }
  const services = [];                     // { name, slug, industrySlug, order }
  const skills = [];                       // { name, slug, serviceSlug, industrySlug, order, searchableName }
  const seenServiceSlugs = new Set();
  const seenSkillSlugs = new Set();
  const serviceOrder = {};                 // industrySlug → running count
  let industryOrder = 0;

  const uniqueSlug = (base, seen) => {
    let slug = base || 'item';
    if (seen.has(slug)) {
      let n = 2;
      while (seen.has(`${base}-${n}`)) n += 1;
      slug = `${base}-${n}`;
    }
    seen.add(slug);
    return slug;
  };

  for (const line of lines) {
    const colon = line.indexOf(':');
    if (colon === -1) continue;
    const industryName = line.slice(0, colon).trim();
    const rest = line.slice(colon + 1).trim();
    const semi = rest.indexOf(';');
    if (semi === -1) continue;
    const serviceName = rest.slice(0, semi).trim();
    const skillsPart = rest.slice(semi + 1).trim();
    if (!industryName || !serviceName) continue;

    const industrySlug = slugify(industryName);
    if (!industryMap.has(industrySlug)) {
      industryOrder += 1;
      industryMap.set(industrySlug, { name: industryName, slug: industrySlug, order: industryOrder });
      serviceOrder[industrySlug] = 0;
    }

    const serviceSlug = uniqueSlug(slugify(serviceName), seenServiceSlugs);
    serviceOrder[industrySlug] += 1;
    services.push({ name: serviceName, slug: serviceSlug, industrySlug, order: serviceOrder[industrySlug] });

    let skillOrder = 0;
    for (const skillName of skillsPart.split(',').map((s) => s.trim()).filter(Boolean)) {
      const skillSlug = uniqueSlug(slugify(skillName), seenSkillSlugs);
      skillOrder += 1;
      skills.push({
        name: skillName,
        slug: skillSlug,
        serviceSlug,
        industrySlug,
        order: skillOrder,
        searchableName: skillName.toLowerCase(),
      });
    }
  }

  return { industries: [...industryMap.values()], services, skills };
}

/* ─── Parsed + presentation-enriched taxonomy ──────────────────────────── */

const parsed = parseTaxonomy(RAW_TAXONOMY);

export const TAXONOMY = parsed;

export const INDUSTRIES = parsed.industries.map((i) => ({
  slug: i.slug,
  name: i.name,
  icon: INDUSTRY_META[i.name]?.icon || 'Grid',
  description: INDUSTRY_META[i.name]?.description || '',
  order: i.order,          // legacy field consumed by GET /api/industries sort
  displayOrder: i.order,   // spec field
  active: true,
}));

export const SERVICES = parsed.services.map((s) => {
  const meta = SERVICE_META[s.name] || {};
  const description = meta.description || '';
  return {
    slug: s.slug,
    name: s.name,
    industrySlug: s.industrySlug,
    icon: meta.icon || 'Wrench',
    creditCost: meta.creditCost ?? 5,
    description,
    desc: description,       // legacy field consumed by existing service cards
    displayOrder: s.order,
    active: true,
  };
});

export const SKILLS = parsed.skills.map((s) => ({
  slug: s.slug,
  name: s.name,
  serviceSlug: s.serviceSlug,
  industrySlug: s.industrySlug,
  searchableName: s.searchableName,
  displayOrder: s.order,
  active: true,
}));

/* ─── Legacy compatibility maps ────────────────────────────────────────── */

/**
 * Old global service slug → new Service slug. Used by the taxonomy migration
 * to re-point existing pros/leads that referenced the retired 12-service list
 * onto the closest new service so nothing is orphaned.
 */
export const LEGACY_SERVICE_SLUG_MAP = {
  plumbing: 'plumbing-pipefitting',
  electrical: 'electrical',
  hvac: 'hvac',
  roofing: 'roofing-siding-sheet-metal',
  lawn: 'landscaping-site-work',
  painting: 'general-contracting-remodeling',
  cleaning: 'commercial-cleaning-turnover',
  handyman: 'general-contracting-remodeling',
  kitchen: 'carpentry-framing',
  bathroom: 'plumbing-pipefitting',
  pest: 'pest-prevention',
  flooring: 'specialty-trades',
};

/**
 * Legacy maps retained ONLY so the historical migrations (001–007) in
 * app/api/migrate/route.js import without error. The final taxonomy migration
 * rebuilds everything from the exports above, so these can be empty.
 */
export const SERVICE_TO_INDUSTRY_SLUG = {};
export const SERVICE_SKILLS = {};
export const LEGACY_INDUSTRY_SLUG_MAP = {};
export const LEGACY_SKILL_SLUG_MAP = {};

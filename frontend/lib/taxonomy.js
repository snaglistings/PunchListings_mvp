/**
 * lib/taxonomy.js
 *
 * Shared repository + importer for the Industry → Service → Skill taxonomy.
 * This is the ONE place that knows how to:
 *   - create the taxonomy indexes (unique slugs, unique names within a parent,
 *     and search indexes)
 *   - idempotently upsert industries / services / skills (bulkWrite, slug-keyed)
 *   - list them with an active filter + displayOrder sort (with a small cache)
 *   - run a relevance search across all three levels
 *
 * Used by lib/seed.js, app/api/migrate/route.js (migration 008), the public
 * GET endpoints, and the admin import/CRUD endpoints. MongoDB here is a plain
 * standalone instance (no replica set), so we rely on idempotent slug-keyed
 * upserts rather than multi-document transactions.
 */
import { v4 as uuidv4 } from 'uuid';
import { slugify } from './industries-data.js';

export { slugify };

/* ─── Indexes ──────────────────────────────────────────────────────────── */

/**
 * Create every taxonomy index. Each createIndex is guarded so a pre-existing
 * incompatible index (or duplicate data mid-migration) never aborts the caller.
 * Name-uniqueness within a parent uses a case-insensitive collation.
 */
export async function ensureTaxonomyIndexes(db) {
  const ci = { locale: 'en', strength: 2 }; // case-insensitive collation
  const safe = (p) => p.catch(() => {});
  await Promise.all([
    // industries
    safe(db.collection('industries').createIndex({ slug: 1 }, { unique: true, background: true })),
    safe(db.collection('industries').createIndex({ displayOrder: 1 }, { background: true })),
    safe(db.collection('industries').createIndex({ name: 1 }, { background: true })),

    // services
    safe(db.collection('services').createIndex({ slug: 1 }, { unique: true, background: true })),
    safe(db.collection('services').createIndex({ industrySlug: 1 }, { background: true })),
    safe(db.collection('services').createIndex({ industryId: 1 }, { background: true })),
    safe(db.collection('services').createIndex({ industryId: 1, name: 1 }, { unique: true, background: true, collation: ci })),
    safe(db.collection('services').createIndex({ displayOrder: 1 }, { background: true })),
    safe(db.collection('services').createIndex({ name: 1 }, { background: true })),

    // skills
    safe(db.collection('skills').createIndex({ slug: 1 }, { unique: true, background: true })),
    safe(db.collection('skills').createIndex({ serviceId: 1 }, { background: true })),
    safe(db.collection('skills').createIndex({ serviceSlug: 1 }, { background: true })),
    safe(db.collection('skills').createIndex({ industryId: 1 }, { background: true })),
    safe(db.collection('skills').createIndex({ industrySlug: 1 }, { background: true })),
    safe(db.collection('skills').createIndex({ serviceId: 1, name: 1 }, { unique: true, background: true, collation: ci })),
    safe(db.collection('skills').createIndex({ searchableName: 1 }, { background: true })),
    safe(db.collection('skills').createIndex({ displayOrder: 1 }, { background: true })),
  ]);
}

/* ─── In-process list cache ────────────────────────────────────────────── */

const CACHE_TTL_MS = 60_000;
const _cache = new Map(); // key → { at, data }

function cacheGet(key) {
  const hit = _cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.data;
  return null;
}
function cacheSet(key, data) {
  _cache.set(key, { at: Date.now(), data });
  return data;
}
export function invalidateTaxonomyCache() {
  _cache.clear();
}

/* ─── Upsert helpers ───────────────────────────────────────────────────── */

const strip = ({ _id, ...rest }) => rest;

/**
 * Build one bulkWrite updateOne op keyed by slug.
 * `alwaysSet` fields overwrite on every run; `onInsert` fields are only set
 * when the row is first created (so admin-managed state is preserved on
 * re-import). `authoritative` promotes active/displayOrder into alwaysSet.
 */
function buildOp({ slug, alwaysSet, onInsert, active, displayOrder, order, authoritative, now }) {
  // Pull `id` out of onInsert BEFORE spreading the rest, otherwise a row with
  // no id (e.g. an admin CSV import) would spread `{ id: undefined }` over the
  // freshly generated uuid and the new document would be persisted with id:null.
  const { id: providedId, ...restOnInsert } = onInsert || {};
  const $set = { ...alwaysSet, slug, updatedAt: now };
  const $setOnInsert = { id: providedId || uuidv4(), createdAt: now, ...restOnInsert };

  if (authoritative) {
    if (active !== undefined) $set.active = active;
    if (displayOrder !== undefined) $set.displayOrder = displayOrder;
    if (order !== undefined) $set.order = order;
  } else {
    if (active !== undefined) $setOnInsert.active = active;
    if (displayOrder !== undefined) $setOnInsert.displayOrder = displayOrder;
    if (order !== undefined) $setOnInsert.order = order;
  }
  return { updateOne: { filter: { slug }, update: { $set, $setOnInsert }, upsert: true } };
}

function summarize(res) {
  return {
    inserted: res.upsertedCount || 0,
    updated: res.modifiedCount || 0,
    matched: res.matchedCount || 0,
  };
}

/**
 * Upsert industries. Returns { inserted, updated, matched, errors }.
 */
export async function upsertIndustries(db, rows, { authoritative = false, now = new Date() } = {}) {
  const errors = [];
  const ops = [];
  for (const r of rows || []) {
    const name = (r.name || '').trim();
    const slug = (r.slug || slugify(name)).trim();
    if (!name || !slug) { errors.push({ row: r, error: 'name and slug required' }); continue; }
    const order = r.displayOrder ?? r.order ?? 0;
    ops.push(buildOp({
      slug,
      alwaysSet: {
        name,
        icon: r.icon || 'Grid',
        description: r.description ?? r.desc ?? '',
        desc: r.description ?? r.desc ?? '',
      },
      onInsert: { id: r.id },
      active: r.active !== undefined ? !!r.active : true,
      displayOrder: order,
      order,
      authoritative,
      now,
    }));
  }
  if (!ops.length) return { inserted: 0, updated: 0, matched: 0, errors };
  const res = await db.collection('industries').bulkWrite(ops, { ordered: false });
  invalidateTaxonomyCache();
  return { ...summarize(res), errors };
}

/**
 * Upsert services. Resolves industryId from industrySlug (which must exist).
 * Returns { inserted, updated, matched, errors }.
 */
export async function upsertServices(db, rows, { authoritative = false, now = new Date() } = {}) {
  const errors = [];
  const industries = await db.collection('industries').find({}).project({ id: 1, slug: 1 }).toArray();
  const idBySlug = new Map(industries.map((c) => [c.slug, c.id]));

  const ops = [];
  for (const r of rows || []) {
    const name = (r.name || '').trim();
    const slug = (r.slug || slugify(name)).trim();
    const industrySlug = (r.industrySlug || '').trim();
    if (!name || !slug) { errors.push({ row: r, error: 'name and slug required' }); continue; }
    if (!industrySlug) { errors.push({ row: r, error: `service '${slug}' missing industrySlug` }); continue; }
    if (!idBySlug.has(industrySlug)) { errors.push({ row: r, error: `industry '${industrySlug}' not found` }); continue; }
    const description = r.description ?? r.desc ?? '';
    const order = r.displayOrder ?? r.order ?? 0;
    ops.push(buildOp({
      slug,
      alwaysSet: {
        name,
        industrySlug,
        industryId: idBySlug.get(industrySlug),
        icon: r.icon || 'Wrench',
        creditCost: Number.isFinite(+r.creditCost) ? parseInt(r.creditCost, 10) : 5,
        description,
        desc: description,
      },
      onInsert: { id: r.id },
      active: r.active !== undefined ? !!r.active : true,
      displayOrder: order,
      authoritative,
      now,
    }));
  }
  if (!ops.length) return { inserted: 0, updated: 0, matched: 0, errors };
  const res = await db.collection('services').bulkWrite(ops, { ordered: false });
  invalidateTaxonomyCache();
  return { ...summarize(res), errors };
}

/**
 * Upsert skills. Resolves serviceId + industry linkage from serviceSlug
 * (which must exist). Returns { inserted, updated, matched, errors }.
 */
export async function upsertSkills(db, rows, { authoritative = false, now = new Date() } = {}) {
  const errors = [];
  const services = await db.collection('services').find({}).project({ id: 1, slug: 1, industrySlug: 1, industryId: 1 }).toArray();
  const svcBySlug = new Map(services.map((s) => [s.slug, s]));

  const ops = [];
  for (const r of rows || []) {
    const name = (r.name || '').trim();
    const slug = (r.slug || slugify(name)).trim();
    const serviceSlug = (r.serviceSlug || '').trim();
    if (!name || !slug) { errors.push({ row: r, error: 'name and slug required' }); continue; }
    if (!serviceSlug) { errors.push({ row: r, error: `skill '${slug}' missing serviceSlug` }); continue; }
    const svc = svcBySlug.get(serviceSlug);
    if (!svc) { errors.push({ row: r, error: `service '${serviceSlug}' not found` }); continue; }
    const order = r.displayOrder ?? r.order ?? 0;
    ops.push(buildOp({
      slug,
      alwaysSet: {
        name,
        serviceSlug,
        serviceId: svc.id,
        industrySlug: svc.industrySlug,
        industryId: svc.industryId ?? null,
        searchableName: name.toLowerCase(),
      },
      onInsert: { id: r.id },
      active: r.active !== undefined ? !!r.active : true,
      displayOrder: order,
      authoritative,
      now,
    }));
  }
  if (!ops.length) return { inserted: 0, updated: 0, matched: 0, errors };
  const res = await db.collection('skills').bulkWrite(ops, { ordered: false });
  invalidateTaxonomyCache();
  return { ...summarize(res), errors };
}

/**
 * Full idempotent import of a complete taxonomy tree, run in dependency order
 * (industries → services → skills) followed by index creation. Used by the
 * seed and by migration 008. Pass authoritative=true to force active/order to
 * match the source data.
 */
export async function importTaxonomy(db, { industries, services, skills }, opts = {}) {
  const now = new Date();
  const o = { ...opts, now };
  const industriesRes = await upsertIndustries(db, industries, o);
  const servicesRes = await upsertServices(db, services, o);
  const skillsRes = await upsertSkills(db, skills, o);
  await ensureTaxonomyIndexes(db);
  return { industries: industriesRes, services: servicesRes, skills: skillsRes };
}

/* ─── Read helpers (active + sorted, cached) ───────────────────────────── */

export async function listIndustries(db, { activeOnly = true } = {}) {
  const key = `ind:${activeOnly}`;
  const cached = cacheGet(key);
  if (cached) return cached;
  const filter = activeOnly ? { active: { $ne: false } } : {};
  const rows = await db.collection('industries').find(filter)
    .sort({ displayOrder: 1, order: 1, name: 1 }).toArray();
  return cacheSet(key, rows.map(strip));
}

export async function listServices(db, { industryId, industrySlug, activeOnly = true } = {}) {
  const key = `svc:${industryId || ''}:${industrySlug || ''}:${activeOnly}`;
  const cached = cacheGet(key);
  if (cached) return cached;
  const filter = {};
  if (activeOnly) filter.active = { $ne: false };
  if (industryId) filter.industryId = industryId;
  if (industrySlug) filter.industrySlug = industrySlug;
  const rows = await db.collection('services').find(filter)
    .sort({ displayOrder: 1, name: 1 }).toArray();
  return cacheSet(key, rows.map(strip));
}

export async function listSkills(db, { serviceId, serviceSlug, industryId, industrySlug, activeOnly = true } = {}) {
  const filter = {};
  if (activeOnly) filter.active = { $ne: false };
  if (serviceId) filter.serviceId = serviceId;
  if (serviceSlug) filter.serviceSlug = serviceSlug;
  if (industryId) filter.industryId = industryId;
  if (industrySlug) filter.industrySlug = industrySlug;
  const rows = await db.collection('skills').find(filter)
    .sort({ displayOrder: 1, name: 1 })
    .collation({ locale: 'en', strength: 2 })
    .toArray();
  return rows.map(strip);
}

/* ─── Relevance search across all three levels ─────────────────────────── */

function escapeRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * score a candidate name against the lowercase query.
 *   exact = 100, prefix = 60, word-boundary = 40, substring = 20, else 0
 */
function relevanceScore(name, q) {
  const n = String(name || '').toLowerCase();
  if (!n) return 0;
  if (n === q) return 100;
  if (n.startsWith(q)) return 60;
  if (new RegExp(`\\b${escapeRegex(q)}`).test(n)) return 40;
  if (n.includes(q)) return 20;
  return 0;
}

/**
 * Unified relevance search. Returns { query, results: [{type, score, ...doc}] }
 * ordered by score then name. `types` restricts which levels are searched.
 */
export async function searchTaxonomy(db, query, { limit = 25, activeOnly = true, types } = {}) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return { query: '', results: [] };
  const wanted = new Set(types && types.length ? types : ['industry', 'service', 'skill']);
  const rx = new RegExp(escapeRegex(q), 'i');
  const activeFilter = activeOnly ? { active: { $ne: false } } : {};
  const results = [];

  if (wanted.has('industry')) {
    const rows = await db.collection('industries')
      .find({ ...activeFilter, $or: [{ name: rx }, { description: rx }] })
      .limit(50).toArray();
    for (const r of rows) {
      const s = Math.max(relevanceScore(r.name, q), relevanceScore(r.description, q) - 15);
      if (s > 0) results.push({ type: 'industry', score: s, ...strip(r) });
    }
  }
  if (wanted.has('service')) {
    const rows = await db.collection('services')
      .find({ ...activeFilter, $or: [{ name: rx }, { description: rx }, { desc: rx }] })
      .limit(100).toArray();
    for (const r of rows) {
      const s = Math.max(relevanceScore(r.name, q), relevanceScore(r.description || r.desc, q) - 15);
      if (s > 0) results.push({ type: 'service', score: s, ...strip(r) });
    }
  }
  if (wanted.has('skill')) {
    const rows = await db.collection('skills')
      .find({ ...activeFilter, $or: [{ searchableName: rx }, { name: rx }] })
      .limit(200).toArray();
    for (const r of rows) {
      const s = relevanceScore(r.searchableName || r.name, q);
      if (s > 0) results.push({ type: 'skill', score: s, ...strip(r) });
    }
  }

  results.sort((a, b) => b.score - a.score || String(a.name).localeCompare(String(b.name)));
  return { query: q, results: results.slice(0, limit) };
}

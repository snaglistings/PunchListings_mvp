import { assertRuntime, legacyMigrationAllowed } from '@/lib/build-safety.mjs';
import {updateMigratedProfile} from '@/lib/profile-migration.mjs';
/**
 * POST /api/migrate
 *
 * Idempotent migration runner following project convention
 * (same pattern as /api/seed — trigger via HTTP, tracked in DB).
 *
 * Applied migrations are recorded in the `migrations` collection so
 * each migration runs exactly once even across multiple POST calls.
 *
 * Migrations:
 *   001_industries_skills — seed industries, skills; backfill pro industryId/skillIds
 */

import { db, json } from '@/lib/api-helpers';
import { getUserFromRequest } from '@/lib/jwt';
import { v4 as uuidv4 } from 'uuid';
import {
  INDUSTRIES,
  SERVICES,
  SKILLS,
  SERVICE_TO_INDUSTRY_SLUG,
  SERVICE_SKILLS,
  LEGACY_INDUSTRY_SLUG_MAP,
  LEGACY_SKILL_SLUG_MAP,
  LEGACY_SERVICE_SLUG_MAP,
} from '@/lib/industries-data';
import {
  upsertIndustries,
  upsertServices,
  upsertSkills,
  ensureTaxonomyIndexes,
} from '@/lib/taxonomy';

const MIGRATIONS = [
  {
    name: '001_industries_skills',
    async up(D) {
      // ── 1. Insert industries (skip existing by slug) ──────────────────
      const existingCats = await D.collection('industries').find({}).toArray();
      const existingSlugs = new Set(existingCats.map((c) => c.slug));

      const newCats = INDUSTRIES
        .filter((c) => !existingSlugs.has(c.slug))
        .map((c) => ({ id: uuidv4(), ...c, createdAt: new Date() }));
      if (newCats.length) await D.collection('industries').insertMany(newCats);

      // Build slug → doc map (covers both old and newly inserted)
      const allCats = [...existingCats, ...newCats];
      const catBySlug = Object.fromEntries(allCats.map((c) => [c.slug, c]));

      // ── 2. Insert skills (skip existing by slug) ──────────────────────
      const existingSkills = await D.collection('skills').find({}).toArray();
      const existingSkillSlugs = new Set(existingSkills.map((s) => s.slug));

      const newSkills = SKILLS
        .filter((s) => !existingSkillSlugs.has(s.slug))
        .map((s) => {
          const cat = catBySlug[s.industrySlug];
          return { id: uuidv4(), ...s, industryId: cat?.id ?? null, createdAt: new Date() };
        });
      if (newSkills.length) await D.collection('skills').insertMany(newSkills);

      // Full skill-slug → doc map
      const allSkills = [...existingSkills, ...newSkills];
      const skillBySlug = Object.fromEntries(allSkills.map((s) => [s.slug, s]));

      // ── 3. Backfill industryId + skillIds on existing pro_profiles ────
      //   Only touches pros that have no industryId yet (idempotent).
      const pros = await D.collection('pro_profiles')
        .find({ industryId: { $exists: false } })
        .toArray();

      for (const pro of pros) {
        const services = Array.isArray(pro.services) ? pro.services : [];

        // Primary industry — derived from first recognised service slug
        const primarySlug = services.find((s) => SERVICE_TO_INDUSTRY_SLUG[s]);
        const catSlug = primarySlug ? SERVICE_TO_INDUSTRY_SLUG[primarySlug] : null;
        const industryId = catSlug ? (catBySlug[catSlug]?.id ?? null) : null;

        // Skill IDs — union of skills across all pro services
        const skillSlugs = [
          ...new Set(services.flatMap((svc) => SERVICE_SKILLS[svc] ?? [])),
        ];
        const skillIds = skillSlugs
          .map((slug) => skillBySlug[slug]?.id)
          .filter(Boolean);

        await updateMigratedProfile(D,pro,{ industryId, skillIds });

        // ── 4. Rebuild pro_skills join collection for this pro ──────────
        // Remove stale entries then re-insert (safe to re-run)
        await D.collection('pro_skills').deleteMany({ proId: pro.id });
        if (skillIds.length) {
          await D.collection('pro_skills').insertMany(
            skillIds.map((skillId) => ({
              id: uuidv4(),
              proId: pro.id,
              skillId,
              createdAt: new Date(),
            }))
          );
        }
      }

      // ── 5. Ensure DB indexes ──────────────────────────────────────────
      await D.collection('industries').createIndex({ slug: 1 }, { unique: true, background: true }).catch(() => {});
      await D.collection('skills').createIndex({ slug: 1 }, { unique: true, background: true }).catch(() => {});
      await D.collection('skills').createIndex({ industryId: 1 }, { background: true }).catch(() => {});
      await D.collection('pro_skills').createIndex({ proId: 1 }, { background: true }).catch(() => {});
      await D.collection('pro_skills').createIndex({ skillId: 1 }, { background: true }).catch(() => {});
      await D.collection('pro_skills').createIndex({ proId: 1, skillId: 1 }, { unique: true, background: true }).catch(() => {});

      return {
        industries: newCats.length,
        skills: newSkills.length,
        prosBackfilled: pros.length,
      };
    },
  },

  /**
   * 002_official_seed_v2 — Replace legacy industry/skill seed with the
   * official 14-industry / 132-skill taxonomy. Remaps existing pro
   * industryId + skillIds via LEGACY_* slug maps so prior assignments
   * survive wherever they map cleanly; anything that doesn't map is
   * dropped and back-filled from `services[]`.
   * Idempotent: re-runs are no-ops because the row in `migrations`
   * blocks repeats.
   */
  {
    name: '002_official_seed_v2',
    async up(D) {
      // ── 1. Snapshot the pre-v2 state so we can remap ───────────────────
      const oldCats   = await D.collection('industries').find({}).toArray();
      const oldSkills = await D.collection('skills').find({}).toArray();
      const oldCatSlugById   = new Map(oldCats.map(c => [c.id, c.slug]));
      const oldSkillSlugById = new Map(oldSkills.map(s => [s.id, s.slug]));

      // Slugs that are part of the new official seed — anything else is legacy.
      const officialCatSlugs   = new Set(INDUSTRIES.map(c => c.slug));
      const officialSkillSlugs = new Set(SKILLS.map(s => s.slug));

      // ── 2. Drop legacy industry/skill docs ─────────────────────────────
      const legacyCatSlugs = oldCats
        .filter(c => !officialCatSlugs.has(c.slug))
        .map(c => c.slug);
      if (legacyCatSlugs.length) {
        await D.collection('industries').deleteMany({ slug: { $in: legacyCatSlugs } });
      }
      const legacySkillSlugs = oldSkills
        .filter(s => !officialSkillSlugs.has(s.slug))
        .map(s => s.slug);
      if (legacySkillSlugs.length) {
        await D.collection('skills').deleteMany({ slug: { $in: legacySkillSlugs } });
      }

      // ── 3. Insert official industries (idempotent by slug) ─────────────
      const remainingCats = await D.collection('industries').find({}).toArray();
      const remainingCatSlugs = new Set(remainingCats.map(c => c.slug));
      const newCats = INDUSTRIES
        .filter(c => !remainingCatSlugs.has(c.slug))
        .map(c => ({ id: uuidv4(), ...c, createdAt: new Date() }));
      if (newCats.length) await D.collection('industries').insertMany(newCats);

      const allCats = [...remainingCats, ...newCats];
      const catBySlug = new Map(allCats.map(c => [c.slug, c]));

      // ── 4. Insert official skills (idempotent by slug) ─────────────────
      const remainingSkills = await D.collection('skills').find({}).toArray();
      const remainingSkillSlugs = new Set(remainingSkills.map(s => s.slug));
      const newSkills = SKILLS
        .filter(s => !remainingSkillSlugs.has(s.slug))
        .map(s => {
          const cat = catBySlug.get(s.industrySlug);
          return { id: uuidv4(), ...s, industryId: cat?.id ?? null, createdAt: new Date() };
        });
      if (newSkills.length) await D.collection('skills').insertMany(newSkills);

      const allSkills = [...remainingSkills, ...newSkills];
      const skillBySlug = new Map(allSkills.map(s => [s.slug, s]));

      // Ensure carryover skills point at the correct industryId AND industrySlug
      // (in case the same slug existed pre-v2 under a different industry).
      for (const s of remainingSkills) {
        if (officialSkillSlugs.has(s.slug)) {
          const official = SKILLS.find(o => o.slug === s.slug);
          const correctCatId = catBySlug.get(official.industrySlug)?.id ?? null;
          if (s.industryId !== correctCatId || s.industrySlug !== official.industrySlug) {
            await D.collection('skills').updateOne(
              { id: s.id },
              { $set: { industryId: correctCatId, industrySlug: official.industrySlug, name: official.name } }
            );
          }
        }
      }

      // ── 5. Remap pros' industryId + skillIds ───────────────────────────
      const remapCat = (oldId) => {
        if (!oldId) return null;
        const oldSlug = oldCatSlugById.get(oldId);
        if (!oldSlug) return null;
        if (officialCatSlugs.has(oldSlug)) return catBySlug.get(oldSlug)?.id ?? null;
        const newSlug = LEGACY_INDUSTRY_SLUG_MAP[oldSlug];
        return newSlug ? (catBySlug.get(newSlug)?.id ?? null) : null;
      };
      const remapSkill = (oldId) => {
        if (!oldId) return null;
        const oldSlug = oldSkillSlugById.get(oldId);
        if (!oldSlug) return null;
        if (officialSkillSlugs.has(oldSlug)) return skillBySlug.get(oldSlug)?.id ?? null;
        const newSlug = LEGACY_SKILL_SLUG_MAP[oldSlug];
        return newSlug ? (skillBySlug.get(newSlug)?.id ?? null) : null;
      };

      const pros = await D.collection('pro_profiles').find({}).toArray();
      let prosRemapped = 0;
      for (const pro of pros) {
        let newCatId = remapCat(pro.industryId);

        const remapped = Array.isArray(pro.skillIds) ? pro.skillIds.map(remapSkill).filter(Boolean) : [];
        // Dedupe (a legacy → official mapping can collapse multiple old ids)
        let newSkillIds = [...new Set(remapped)];

        // If industry/skills missing, derive from legacy services[] as a fallback
        if (!newCatId || newSkillIds.length === 0) {
          const services = Array.isArray(pro.services) ? pro.services : [];
          if (!newCatId) {
            const primarySvc = services.find(s => SERVICE_TO_INDUSTRY_SLUG[s]);
            const fallbackCatSlug = primarySvc ? SERVICE_TO_INDUSTRY_SLUG[primarySvc] : null;
            newCatId = fallbackCatSlug ? (catBySlug.get(fallbackCatSlug)?.id ?? null) : null;
          }
          if (newSkillIds.length === 0) {
            const slugs = [...new Set(services.flatMap(svc => SERVICE_SKILLS[svc] ?? []))];
            newSkillIds = slugs.map(slug => skillBySlug.get(slug)?.id).filter(Boolean);
          }
        }

        await updateMigratedProfile(D,pro,{ industryId: newCatId, skillIds: newSkillIds, updatedAt: new Date() });

        // Rebuild pro_skills join collection
        await D.collection('pro_skills').deleteMany({ proId: pro.id });
        if (newSkillIds.length) {
          await D.collection('pro_skills').insertMany(
            newSkillIds.map(skillId => ({
              id: uuidv4(),
              proId: pro.id,
              skillId,
              createdAt: new Date(),
            }))
          );
        }
        prosRemapped++;
      }

      // ── 6. Re-assert indexes (safe to re-run) ──────────────────────────
      await D.collection('industries').createIndex({ slug: 1 }, { unique: true, background: true }).catch(() => {});
      await D.collection('skills').createIndex({ slug: 1 }, { unique: true, background: true }).catch(() => {});
      await D.collection('skills').createIndex({ industryId: 1 }, { background: true }).catch(() => {});
      await D.collection('pro_skills').createIndex({ proId: 1 }, { background: true }).catch(() => {});
      await D.collection('pro_skills').createIndex({ skillId: 1 }, { background: true }).catch(() => {});
      await D.collection('pro_skills').createIndex({ proId: 1, skillId: 1 }, { unique: true, background: true }).catch(() => {});
      await D.collection('pro_profiles').createIndex({ industryId: 1 }, { background: true }).catch(() => {});

      return {
        industriesAdded:   newCats.length,
        skillsAdded:       newSkills.length,
        legacyCatsRemoved: legacyCatSlugs.length,
        legacySkillsRemoved: legacySkillSlugs.length,
        prosRemapped,
      };
    },
  },

  /**
   * 004_dedupe_industries_skills — Hard cleanup of duplicate `industries`
   * and `skills` rows that accumulated when the seed ran multiple times
   * before the unique index existed. Idempotent: dedupes by slug, keeps
   * the EARLIEST row (oldest createdAt; ties broken by id), remaps every
   * pro_profile.industryId / skillIds / pro_skills.skillId that pointed
   * at a deleted duplicate to the surviving row, then re-asserts unique
   * indexes (which will now succeed).
   *
   * MUST run before 003 (which assumes one row per slug). Migrations run
   * in array order, so this is placed BEFORE 003_normalize_carryover_skills.
   */
  {
    name: '004_dedupe_industries_skills',
    async up(D) {
      const remapCat = {};   // duplicateId → keptId
      const remapSkill = {}; // duplicateId → keptId
      let industriesDeleted = 0;
      let skillsDeleted = 0;

      // ── Industries ─────────────────────────────────────────────────────
      const catGroups = await D.collection('industries').aggregate([
        { $group: { _id: '$slug', ids: { $push: { id: '$id', createdAt: '$createdAt' } }, count: { $sum: 1 } } },
        { $match: { count: { $gt: 1 } } },
      ]).toArray();
      for (const g of catGroups) {
        // Oldest first; fall back to id sort for deterministic tie-break
        g.ids.sort((a, b) => {
          const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
          const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
          if (ta !== tb) return ta - tb;
          return (a.id || '').localeCompare(b.id || '');
        });
        const keptId = g.ids[0].id;
        const dupIds = g.ids.slice(1).map(x => x.id);
        for (const d of dupIds) remapCat[d] = keptId;
        await D.collection('industries').deleteMany({ id: { $in: dupIds } });
        industriesDeleted += dupIds.length;
      }

      // ── Skills ─────────────────────────────────────────────────────────
      const skillGroups = await D.collection('skills').aggregate([
        { $group: { _id: '$slug', ids: { $push: { id: '$id', createdAt: '$createdAt' } }, count: { $sum: 1 } } },
        { $match: { count: { $gt: 1 } } },
      ]).toArray();
      for (const g of skillGroups) {
        g.ids.sort((a, b) => {
          const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
          const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
          if (ta !== tb) return ta - tb;
          return (a.id || '').localeCompare(b.id || '');
        });
        const keptId = g.ids[0].id;
        const dupIds = g.ids.slice(1).map(x => x.id);
        for (const d of dupIds) remapSkill[d] = keptId;
        await D.collection('skills').deleteMany({ id: { $in: dupIds } });
        skillsDeleted += dupIds.length;
      }

      // ── Remap pro_profiles.industryId + skillIds ───────────────────────
      let prosUpdated = 0;
      if (Object.keys(remapCat).length || Object.keys(remapSkill).length) {
        const pros = await D.collection('pro_profiles').find({}).toArray();
        for (const pro of pros) {
          const newCatId = pro.industryId && remapCat[pro.industryId] ? remapCat[pro.industryId] : pro.industryId;
          const oldSkillIds = Array.isArray(pro.skillIds) ? pro.skillIds : [];
          const newSkillIds = [...new Set(oldSkillIds.map(id => remapSkill[id] || id))];
          const catChanged = newCatId !== pro.industryId;
          const skillsChanged =
            oldSkillIds.length !== newSkillIds.length ||
            oldSkillIds.some((id, i) => id !== newSkillIds[i]);
          if (catChanged || skillsChanged) {
            await updateMigratedProfile(D,pro,{ industryId: newCatId, skillIds: newSkillIds, updatedAt: new Date() });
            prosUpdated++;
          }
        }
      }

      // ── Remap pro_skills.skillId, then drop duplicates ─────────────────
      let proSkillsRemapped = 0;
      if (Object.keys(remapSkill).length) {
        for (const [dup, kept] of Object.entries(remapSkill)) {
          const r = await D.collection('pro_skills').updateMany(
            { skillId: dup },
            { $set: { skillId: kept } }
          );
          proSkillsRemapped += r.modifiedCount || 0;
        }
      }
      // Drop any (proId, skillId) duplicates that resulted from remap
      const psGroups = await D.collection('pro_skills').aggregate([
        { $group: { _id: { proId: '$proId', skillId: '$skillId' }, ids: { $push: '$id' }, count: { $sum: 1 } } },
        { $match: { count: { $gt: 1 } } },
      ]).toArray();
      let proSkillsDeduped = 0;
      for (const g of psGroups) {
        const drop = g.ids.slice(1);
        await D.collection('pro_skills').deleteMany({ id: { $in: drop } });
        proSkillsDeduped += drop.length;
      }

      // ── Re-assert unique indexes (now safe) ────────────────────────────
      await D.collection('industries').createIndex({ slug: 1 }, { unique: true, background: true }).catch(() => {});
      await D.collection('skills').createIndex({ slug: 1 }, { unique: true, background: true }).catch(() => {});
      await D.collection('pro_skills').createIndex({ proId: 1, skillId: 1 }, { unique: true, background: true }).catch(() => {});

      return {
        industriesDeleted,
        skillsDeleted,
        prosUpdated,
        proSkillsRemapped,
        proSkillsDeduped,
      };
    },
  },

  /**
   * 005_geo_and_perf_indexes — Additive, backward-compatible indexes for
   * scalability: 2dsphere on pro_profiles + leads + jobs for geo queries,
   * plus hot-path single-field indexes used by lead listing / chat / forum.
   * Existing `{lat,lng}` numeric fields stay as-is — the 2dsphere index uses
   * a parallel `location` GeoJSON-Point field which we backfill here.
   * Safe to re-run: collMod-style, swallows duplicate-key index errors.
   */
  {
    name: '005_geo_and_perf_indexes',
    async up(D) {
      // Backfill GeoJSON `location` for documents that have lat/lng but no
      // `location.coordinates` yet. Pure additive.
      const ensureLocation = async (collName) => {
        const c = D.collection(collName);
        const docs = await c.find({ lat: { $exists: true }, lng: { $exists: true }, 'location.coordinates': { $exists: false } })
          .project({ _id: 1, id: 1, userId:1, updatedAt:1, lat: 1, lng: 1 }).toArray();
        for (const d of docs) {
          if (typeof d.lat === 'number' && typeof d.lng === 'number') {
            const location={type:'Point',coordinates:[d.lng,d.lat]};
            if(collName==='pro_profiles')await updateMigratedProfile(D,d,{location});
            else await c.updateOne({_id:d._id,id:d.id,lat:d.lat,lng:d.lng,'location.coordinates':{$exists:false}},{$set:{location}});
          }
        }
        return docs.length;
      };
      const proFilled  = await ensureLocation('pro_profiles');
      const leadFilled = await ensureLocation('leads');
      const jobFilled  = await ensureLocation('jobs');

      // 2dsphere indexes (geo)
      await D.collection('pro_profiles').createIndex({ location: '2dsphere' }, { background: true }).catch(() => {});
      await D.collection('leads').createIndex({ location: '2dsphere' }, { background: true }).catch(() => {});
      await D.collection('jobs').createIndex({ location: '2dsphere' }, { background: true }).catch(() => {});

      // Hot-path indexes
      await D.collection('leads').createIndex({ status: 1, createdAt: -1 }, { background: true }).catch(() => {});
      await D.collection('leads').createIndex({ serviceSlug: 1, status: 1 }, { background: true }).catch(() => {});
      await D.collection('chat_messages').createIndex({ roomId: 1, createdAt: 1 }, { background: true }).catch(() => {});
      await D.collection('chat_rooms').createIndex({ participants: 1, lastMessageAt: -1 }, { background: true }).catch(() => {});
      await D.collection('notifications').createIndex({ userId: 1, read: 1, createdAt: -1 }, { background: true }).catch(() => {});
      await D.collection('forum_posts').createIndex({ industry: 1, isPinned: -1, createdAt: -1 }, { background: true }).catch(() => {});
      await D.collection('credits_transactions').createIndex({ proId: 1, createdAt: -1 }, { background: true }).catch(() => {});

      return { proFilled, leadFilled, jobFilled };
    },
  },

  /**
   * 006_rename_automatch_skills_to_services — Renames the long-standing
   * `pro_profiles.autoMatch.skills` field to `pro_profiles.autoMatch.services`
   * across every pro document. The field has always stored service slugs
   * (not granular skill ids) — this rename aligns it with the rest of the
   * codebase where "skills" was retired in favor of one global "services"
   * vocabulary. Idempotent: skips pros that already have `autoMatch.services`.
   */
  {
    name: '006_rename_automatch_skills_to_services',
    async up(D) {
      const pros = await D.collection('pro_profiles').find({
        'autoMatch.skills': { $exists: true },
      }).toArray();

      let renamed = 0;
      for (const pro of pros) {
        const am = pro.autoMatch || {};
        const services = Array.isArray(am.services) && am.services.length ? am.services : (Array.isArray(am.skills) ? am.skills : []);
        await updateMigratedProfile(D,pro,{'autoMatch.services':services},{unsetLegacySkills:true});
        renamed++;
      }
      return { prosRenamed: renamed };
    },
  },

  /**
   * 003_normalize_carryover_skills — Fix any pre-v2 skills whose `slug`
   * happens to match an official slug but whose `industrySlug` / `name`
   * still point at the old taxonomy. Pure cleanup, idempotent.
   */
  {
    name: '003_normalize_carryover_skills',
    async up(D) {
      const cats = await D.collection('industries').find({}).toArray();
      const catIdBySlug = new Map(cats.map(c => [c.slug, c.id]));

      let fixed = 0;
      for (const official of SKILLS) {
        const dbSkill = await D.collection('skills').findOne({ slug: official.slug });
        if (!dbSkill) continue;
        const correctCatId = catIdBySlug.get(official.industrySlug) ?? null;
        const needs =
          dbSkill.industrySlug !== official.industrySlug ||
          dbSkill.industryId   !== correctCatId ||
          dbSkill.name         !== official.name;
        if (needs) {
          await D.collection('skills').updateOne(
            { id: dbSkill.id },
            { $set: {
              industrySlug: official.industrySlug,
              industryId:   correctCatId,
              name:         official.name,
            } }
          );
          fixed++;
        }
      }
      return { skillsNormalized: fixed };
    },
  },
  /**
   * 007_rename_categories_to_industries — Renames the `categories` MongoDB
   * collection to `industries` for deployments that ran before the
   * categories→industries terminology change. Also renames the
   * `forum_posts.category` field to `forum_posts.industry`.
   * Idempotent: skips if `categories` collection is already empty/absent.
   */
  {
    name: '007_rename_categories_to_industries',
    async up(D) {
      // ── 1. Rename categories → industries collection ───────────────────
      // Use listCollections so we know whether 'industries' namespace
      // physically exists (countDocuments returns 0 for both absent and
      // empty collections — we must distinguish them before renameCollection).
      const industriesExists = (await D.listCollections({ name: 'industries' }).toArray()).length > 0;
      const oldCats = await D.collection('categories').countDocuments();
      const newCats = industriesExists ? await D.collection('industries').countDocuments() : 0;
      let collectionRenamed = false;

      if (oldCats > 0) {
        if (!industriesExists || newCats === 0) {
          // Target is absent or is an empty stub — drop stub if present, then rename
          if (industriesExists && newCats === 0) {
            await D.collection('industries').drop();
          }
          await D.admin().command({
            renameCollection: `${D.databaseName}.categories`,
            to: `${D.databaseName}.industries`,
            dropTarget: false,
          });
          collectionRenamed = true;
        } else {
          // Both collections have data — merge missing docs then drop old
          const existing = await D.collection('categories').find({}).toArray();
          const keptSlugs = new Set(
            (await D.collection('industries').find({}).project({ slug: 1 }).toArray()).map(d => d.slug)
          );
          const toInsert = existing.filter(d => !keptSlugs.has(d.slug));
          if (toInsert.length) await D.collection('industries').insertMany(toInsert);
          await D.collection('categories').drop();
          collectionRenamed = true;
        }
      }

      // ── 2. Rename forum_posts.category → forum_posts.industry ─────────
      const forumResult = await D.collection('forum_posts').updateMany(
        { category: { $exists: true } },
        [{ $set: { industry: '$category' } }, { $unset: 'category' }]
      );

      return {
        collectionRenamed,
        oldCategoriesCount: oldCats,
        forumPostsUpdated: forumResult.modifiedCount,
      };
    },
  },

  /**
   * 008_industry_service_skill_taxonomy — Rebuild the taxonomy to the
   * normalised Industry → Service → Skill model and REPLACE the retired
   * global service list. Idempotent:
   *   1. Upsert the new industries / services / skills (slug-keyed).
   *   2. Re-map every pro's services (LEGACY_SERVICE_SLUG_MAP) and rebuild
   *      their derived industryId / skillIds / pro_skills join rows.
   *   3. Re-map every lead's serviceSlug/serviceId onto a current service.
   *   4. Delete taxonomy rows whose slug is no longer part of the taxonomy.
   *   5. (Re)create taxonomy indexes after the data is clean.
   */
  {
    name: '008_industry_service_skill_taxonomy',
    async up(D) {
      const FALLBACK = 'general-contracting-remodeling';
      const newIndustrySlugs = INDUSTRIES.map((i) => i.slug);
      const newServiceSlugs = SERVICES.map((s) => s.slug);
      const newSkillSlugs = SKILLS.map((s) => s.slug);
      const newServiceSet = new Set(newServiceSlugs);

      // ── 1. Upsert taxonomy (authoritative = force active + displayOrder) ──
      const indRes = await upsertIndustries(D, INDUSTRIES, { authoritative: true });
      const svcRes = await upsertServices(D, SERVICES, { authoritative: true });
      const skRes = await upsertSkills(D, SKILLS, { authoritative: true });

      // Fresh lookup maps (post-upsert) restricted to the current taxonomy
      const svcDocs = await D.collection('services').find({ slug: { $in: newServiceSlugs } }).toArray();
      const svcBySlug = Object.fromEntries(svcDocs.map((s) => [s.slug, s]));
      const skillDocs = await D.collection('skills').find({ slug: { $in: newSkillSlugs } }).toArray();
      const skillsByServiceSlug = {};
      for (const k of skillDocs) (skillsByServiceSlug[k.serviceSlug] ||= []).push(k);

      const mapServiceSlug = (slug) => {
        if (slug && newServiceSet.has(slug)) return slug;
        return LEGACY_SERVICE_SLUG_MAP[slug] || null;
      };

      // ── 2. Re-map pros ──────────────────────────────────────────────────
      const pros = await D.collection('pro_profiles').find({}).toArray();
      let prosRemapped = 0;
      for (const pro of pros) {
        const oldServices = Array.isArray(pro.services) ? pro.services : [];
        let mapped = [...new Set(oldServices.map(mapServiceSlug).filter(Boolean))];
        if (oldServices.length > 0 && mapped.length === 0) mapped = [FALLBACK];

        const svcList = mapped.map((s) => svcBySlug[s]).filter(Boolean);
        const serviceIds = svcList.map((s) => s.id);
        const industryId = svcList[0]?.industryId ?? null;
        const skillIds = [
          ...new Set(mapped.flatMap((s) => (skillsByServiceSlug[s] || []).map((k) => k.id))),
        ].slice(0, 6);

        await updateMigratedProfile(D,pro,{ services: mapped, serviceIds, industryId, skillIds });

        await D.collection('pro_skills').deleteMany({ proId: pro.id });
        if (skillIds.length) {
          await D.collection('pro_skills').insertMany(
            skillIds.map((skillId) => ({ id: uuidv4(), proId: pro.id, skillId, createdAt: new Date() }))
          );
        }
        prosRemapped++;
      }

      // ── 3. Re-map leads ─────────────────────────────────────────────────
      const leads = await D.collection('leads').find({}).toArray();
      let leadsRemapped = 0;
      for (const lead of leads) {
        const ns = mapServiceSlug(lead.serviceSlug) || FALLBACK;
        const svc = svcBySlug[ns];
        if (!svc) continue;
        if (lead.serviceSlug !== ns || lead.serviceId !== svc.id) {
          await D.collection('leads').updateOne(
            { id: lead.id },
            { $set: { serviceSlug: ns, serviceId: svc.id } }
          );
          leadsRemapped++;
        }
      }

      // ── 4. Delete retired taxonomy rows ─────────────────────────────────
      const delServices = await D.collection('services').deleteMany({ slug: { $nin: newServiceSlugs } });
      const delSkills = await D.collection('skills').deleteMany({ slug: { $nin: newSkillSlugs } });
      const delIndustries = await D.collection('industries').deleteMany({ slug: { $nin: newIndustrySlugs } });

      // ── 5. Ensure indexes on the now-clean taxonomy ────────────────────
      await ensureTaxonomyIndexes(D);

      return {
        industries: indRes,
        services: svcRes,
        skills: skRes,
        prosRemapped,
        leadsRemapped,
        removed: {
          services: delServices.deletedCount,
          skills: delSkills.deletedCount,
          industries: delIndustries.deletedCount,
        },
      };
    },
  },
];

/**
 * Run every pending migration in dependency order. Idempotent: each migration
 * is guarded by a record in the `migrations` collection, so already-applied
 * ones are skipped. Exported so it can be invoked in-process by the cold-start
 * bootstrap (lib/migrate-bootstrap.js) as well as by the admin POST handler.
 */
export async function runMigrations(D) {
  assertRuntime('Database migrations');
  if(!legacyMigrationAllowed(process.env,D?.databaseName??null))throw Error('Legacy migrations require a confirmed disposable database');
  const results = [];
  for (const migration of MIGRATIONS) {
    const already = await D.collection('migrations').findOne({ name: migration.name });
    if (already) {
      results.push({ name: migration.name, status: 'skipped' });
      continue;
    }
    const detail = await migration.up(D);
    await D.collection('migrations').insertOne({
      id: uuidv4(),
      name: migration.name,
      appliedAt: new Date(),
    });
    results.push({ name: migration.name, status: 'applied', detail });
  }
  return results;
}

export async function POST(req) {
  try {
    if(!legacyMigrationAllowed(process.env))return json({error:'Legacy migrations require a separately approved migration procedure'},409);
    const D = await db();
    const user = await getUserFromRequest(req, D);
    if (!user || user.role !== 'admin') return json({ error: 'admin only' }, 403);
    const results = await runMigrations(D);
    return json({ ok: true, results });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

/** GET — inspect which migrations have been applied */
export async function GET(req) {
  try {
    const D = await db();
    const user = await getUserFromRequest(req, D);
    if (!user || user.role !== 'admin') return json({ error: 'admin only' }, 403);
    const applied = await D.collection('migrations').find({}).sort({ appliedAt: 1 }).toArray();
    const pending = MIGRATIONS.filter((m) => !applied.find((a) => a.name === m.name)).map((m) => m.name);
    return json({
      applied: applied.map(({ _id, ...m }) => m),
      pending,
    });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

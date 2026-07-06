import { db, json, stripPwd, homeProScore } from '@/lib/api-helpers';

export async function GET(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    // Support lookup by profile id OR user id (wallet page passes user.id)
    const pro = await D.collection('pro_profiles').findOne({ $or: [{ id }, { userId: id }] });
    if (!pro) return json({ error: 'not found' }, 404);

    const [reviews, appointments, category, skills] = await Promise.all([
      D.collection('reviews').find({ proId: id }).sort({ createdAt: -1 }).toArray(),
      D.collection('appointments').find({ proId: id }).toArray(),
      // category — null when pro has no categoryId yet (backward compat)
      pro.categoryId
        ? D.collection('categories').findOne({ id: pro.categoryId }).then((c) => c ? (({ _id, ...r }) => r)(c) : null)
        : Promise.resolve(null),
      // skills — empty array when pro has no skillIds yet
      pro.skillIds?.length
        ? D.collection('skills').find({ id: { $in: pro.skillIds } }).toArray().then((rows) => rows.map(({ _id, ...s }) => s))
        : Promise.resolve([]),
    ]);

    return json({
      ...stripPwd(pro),
      category,
      skills,
      reviews: reviews.map(stripPwd),
      homeProScore: homeProScore(pro),
      appointmentCount: appointments.length,
    });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

export async function PUT(req, { params }) {
  try {
    const { id } = await params;
    const body = await req.json();
    const D = await db();
    const update = { ...body, updatedAt: new Date() };
    delete update._id; delete update.id; delete update.userId;

    // sameAsHomeAddress: mirror home → business address when true
    if (update.sameAsHomeAddress) {
      update.businessStreet  = update.street  ?? update.businessStreet  ?? '';
      update.businessCity    = update.city    ?? update.businessCity    ?? '';
      update.businessState   = update.state   ?? update.businessState   ?? '';
      update.businessZipcode = update.zipcode ?? update.businessZipcode ?? '';
    }

    // Ensure credential arrays stay arrays
    for (const key of ['proInsurances', 'proLicenses', 'proCertificates']) {
      if (update[key] !== undefined && !Array.isArray(update[key])) update[key] = [];
    }

    // Derive ownerName from firstName/lastName if provided
    if ((update.firstName || update.lastName) && !update.ownerName) {
      update.ownerName = `${update.firstName || ''} ${update.lastName || ''}`.trim();
    }

    await D.collection('pro_profiles').updateOne({ id }, { $set: update });
    const pro = await D.collection('pro_profiles').findOne({ id });
    return json({ ok: true, pro: { ...stripPwd(pro), homeProScore: homeProScore(pro) } });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

/**
 * PATCH /api/pros/:id
 * Partial update for category and/or skills only.
 * Accepts: { categoryId?: string|null, skillIds?: string[] }
 * Updates both the denormalised array on pro_profiles and the pro_skills join collection.
 */
export async function PATCH(req, { params }) {
  try {
    const { id } = await params;
    const body = await req.json();
    const D = await db();

    const pro = await D.collection('pro_profiles').findOne({ id });
    if (!pro) return json({ error: 'pro not found' }, 404);

    const patch = {};

    // ── categoryId ───────────────────────────────────────────────────────
    if ('categoryId' in body) {
      if (body.categoryId === null) {
        patch.categoryId = null;
      } else {
        const cat = await D.collection('categories').findOne({ id: body.categoryId });
        if (!cat) return json({ error: `category '${body.categoryId}' not found` }, 422);
        patch.categoryId = cat.id;
      }
    }

    // ── skillIds ─────────────────────────────────────────────────────────
    if ('skillIds' in body) {
      if (!Array.isArray(body.skillIds)) return json({ error: 'skillIds must be an array' }, 422);

      // Validate all IDs exist
      if (body.skillIds.length) {
        const found = await D.collection('skills').find({ id: { $in: body.skillIds } }).toArray();
        if (found.length !== body.skillIds.length) {
          const missing = body.skillIds.filter((sid) => !found.find((s) => s.id === sid));
          return json({ error: `unknown skill id(s): ${missing.join(', ')}` }, 422);
        }
      }

      patch.skillIds = body.skillIds;

      // Sync pro_skills join collection
      await D.collection('pro_skills').deleteMany({ proId: id });
      if (body.skillIds.length) {
        await D.collection('pro_skills').insertMany(
          body.skillIds.map((skillId) => ({
            id: require('crypto').randomUUID(),
            proId: id,
            skillId,
            createdAt: new Date(),
          }))
        );
      }
    }

    if (!Object.keys(patch).length) return json({ error: 'no valid fields to update (accepted: categoryId, skillIds)' }, 422);

    patch.updatedAt = new Date();
    await D.collection('pro_profiles').updateOne({ id }, { $set: patch });

    const updated = await D.collection('pro_profiles').findOne({ id });
    const [category, skills] = await Promise.all([
      updated.categoryId
        ? D.collection('categories').findOne({ id: updated.categoryId }).then((c) => c ? (({ _id, ...r }) => r)(c) : null)
        : Promise.resolve(null),
      updated.skillIds?.length
        ? D.collection('skills').find({ id: { $in: updated.skillIds } }).toArray().then((rows) => rows.map(({ _id, ...s }) => s))
        : Promise.resolve([]),
    ]);

    return json({
      ok: true,
      pro: { ...stripPwd(updated), category, skills, homeProScore: homeProScore(updated) },
    });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

import {publicProject} from '@/lib/core-integrity.mjs';
import { db, json, stripPwd } from '@/lib/api-helpers';

/**
 * GET /api/pro/projects/[id]
 * Public read-only view for shareable project pages.
 * Strips the street address — only city/state/zip are returned.
 * Also enriches with the pro's display info (businessName, avatarUrl) for the preview UI.
 */
export async function GET(_req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const project = await D.collection('pro_projects').findOne({ id }, { projection: { _id: 0 } });
    if (!project) return json({ error: 'project not found' }, 404);

    const pro = project.proId
      ? await D.collection('pro_profiles').findOne(
          { id: project.proId },
          { projection: { _id: 0, id: 1, businessName: 1, avatarUrl: 1, rating: 1, slug: 1, ownerName: 1 } }
        )
      : null;

    // Public-safe: mask street
    if (project.address) {
      project.address = {
        city: project.address.city || '',
        state: project.address.state || '',
        zip: project.address.zip || '',
      };
    }

    return json({ project: publicProject(project), pro: pro ? stripPwd(pro) : null });
  } catch (err) {
    console.error('[pro/projects/public] GET failed:', err?.message);
    return json({ error: 'Failed to load project' }, 500);
  }
}

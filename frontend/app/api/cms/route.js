/**
 * GET  /api/cms?slug=terms          — get a CMS page by slug
 * GET  /api/cms                     — list all CMS pages (slugs only)
 * PUT  /api/cms                     — upsert a CMS page (admin only)
 * DELETE /api/cms?slug=             — reset to default (admin only)
 */
import { db, json } from '@/lib/api-helpers';
import { requireAdminOrSubAdmin } from '@/lib/rbac';
import { logAudit, ipFromReq } from '@/lib/audit';
import { v4 as uuidv4 } from 'uuid';

const DEFAULT_PAGES = {
  terms: { title: 'Terms of Service', content: '# Terms of Service\n\nLast updated: Jan 1, 2026\n\n## Acceptance\nBy using Punchlistings you agree to these terms.\n\n## Services\nPunchlistings connects homeowners with service professionals.\n\n## Credits & Payments\nCredits are non-refundable except at admin discretion.\n\n## User Conduct\nYou agree not to misuse the platform or submit fraudulent requests.\n\n## Limitation of Liability\nPunchlistings is not liable for the quality of services provided by pros.\n\n## Contact\ncontact@punchlistings.com' },
  privacy: { title: 'Privacy Policy', content: '# Privacy Policy\n\nLast updated: Jan 1, 2026\n\n## Data We Collect\nWe collect name, email, address, and service history.\n\n## How We Use It\nTo match you with service providers and improve the platform.\n\n## Data Sharing\nWe never sell your data. We share minimal info with pros you\'ve unlocked.\n\n## Cookies\nWe use session cookies for authentication only.\n\n## Your Rights\nYou may request data deletion at any time via contact@punchlistings.com.' },
  guidelines: { title: 'Community Guidelines', content: '# Community Guidelines\n\nLast updated: Jan 1, 2026\n\n## Be Respectful\nTreat all users with respect regardless of background.\n\n## Honest Reviews\nOnly leave reviews for services you\'ve genuinely received.\n\n## No Spam\nDo not post duplicate or irrelevant content in the forum.\n\n## Report Issues\nUse the report button for inappropriate content. Do not retaliate.\n\n## Consequences\nViolations may result in suspension or permanent ban.' },
  support: { title: 'Help & Support', content: '# Help & Support\n\n## Getting Started\n- Clients: Post a request and pros will contact you\n- Pros: Set up your profile, buy credits, reveal leads\n\n## Billing & Credits\n- Credits are used to unlock client contact info\n- Purchase credits from your wallet page\n- Contact support for billing issues\n\n## Disputes\nFor unresolved disputes with a pro or client, open a Help request.\n\n## Contact Us\nEmail: support@punchlistings.com\nResponse time: 1-2 business days' },
};

export async function GET(req) {
  try {
    const D = await db();
    const { searchParams } = new URL(req.url);
    const slug = searchParams.get('slug');
    if (slug) {
      const page = await D.collection('cms_pages').findOne({ slug });
      if (page) return json({ slug, title: page.title, content: page.content, updatedAt: page.updatedAt });
      const def = DEFAULT_PAGES[slug];
      if (def) return json({ slug, ...def, isDefault: true });
      return json({ error: 'page not found' }, 404);
    }
    // List all slugs
    const pages = await D.collection('cms_pages').find({}, { projection: { slug: 1, title: 1, updatedAt: 1, _id: 0 } }).toArray();
    const slugSet = new Set(pages.map(p => p.slug));
    const defaults = Object.entries(DEFAULT_PAGES).filter(([s]) => !slugSet.has(s)).map(([s, p]) => ({ slug: s, title: p.title, isDefault: true }));
    return json([...pages, ...defaults]);
  } catch (err) { return json({ error: err.message }, 500); }
}

export async function PUT(req) {
  try {
    const D = await db();
    const actor = await requireAdminOrSubAdmin(req, D);
    if (!actor) return json({ error: 'forbidden' }, 403);
    const body = await req.json();
    const { slug, title, content } = body;
    if (!slug || !title || !content) return json({ error: 'slug, title, and content required' }, 400);
    const now = new Date();
    await D.collection('cms_pages').updateOne({ slug }, { $set: { slug, title, content, updatedAt: now, updatedBy: actor.id } }, { upsert: true });
    await logAudit(D, { actorId: actor.id, actorRole: actor.role, action: 'cms.update', target: { slug }, ip: ipFromReq(req), ua: req.headers.get('user-agent') });
    return json({ ok: true, slug, title });
  } catch (err) { return json({ error: err.message }, 500); }
}

export async function DELETE(req) {
  try {
    const D = await db();
    const actor = await requireAdminOrSubAdmin(req, D);
    if (!actor) return json({ error: 'forbidden' }, 403);
    const { searchParams } = new URL(req.url);
    const slug = searchParams.get('slug');
    if (!slug) return json({ error: 'slug required' }, 400);
    await D.collection('cms_pages').deleteOne({ slug });
    return json({ ok: true, reset: true });
  } catch (err) { return json({ error: err.message }, 500); }
}

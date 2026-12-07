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

import {DEFAULT_PAGES,POLICY_SLUGS,policyView,archivePolicy} from '@/lib/legal-policies.mjs';


export async function GET(req) {
  try {
    const D = await db();
    const { searchParams } = new URL(req.url);
    const slug = searchParams.get('slug');
    if (slug) {
      const page = await D.collection('cms_pages').findOne({ slug });
      if(POLICY_SLUGS.includes(slug))return json(policyView(slug,page));
      if(Object.hasOwn(DEFAULT_PAGES,slug)){
        if(page&&(!page._id||await D.collection('cms_pages').findOne({slug,_id:{$ne:page._id}})))return json({error:'Page identity requires reconciliation'},409);
        return json(policyView(slug,page));
      }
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
    if (!Object.hasOwn(DEFAULT_PAGES,slug)||typeof title!=='string'||!title.trim()||title.length>200||typeof content!=='string'||!content.trim()||content.length>100000) return json({ error: 'slug, title, and content required' }, 400);
    const now = new Date();
    const previous=await D.collection('cms_pages').findOne({slug});
    if(previous&&(!previous._id||await D.collection('cms_pages').findOne({slug,_id:{$ne:previous._id}})))return json({error:'Page identity requires reconciliation'},409);
    if(body.expectedVersion!==policyView(slug,previous).version)return json({error:'Page changed. Reload before publishing.'},409);
    const next={slug,title,content,updatedAt:now,updatedBy:actor.id,revision:uuidv4(),isDefault:false};
    if(POLICY_SLUGS.includes(slug)){
      if(body.expectedVersion!==policyView(slug,previous).version)return json({error:'Policy changed. Reload before publishing.'},409);
      await archivePolicy(D,policyView(slug,previous));
      await archivePolicy(D,policyView(slug,next));
    }
    const filter=previous?{_id:previous._id,slug,revision:previous.revision??null,title:previous.title,content:previous.content,updatedAt:previous.updatedAt??null}:{_id:'cms:'+slug,slug,revision:{$exists:false}};
    const result=await D.collection('cms_pages').updateOne(filter,{$set:next},{upsert:!previous});
    if(previous&&!result.matchedCount)return json({error:'Page changed. Reload before publishing.'},409);
    await logAudit(D, { actorId: actor.id, actorRole: actor.role, action: 'cms.update', target: { slug }, ip: ipFromReq(req), ua: req.headers.get('user-agent') });
    return json({ ok: true, slug, title });
  } catch (err) {
    if (err.code === 11000) return json({error:'Page changed. Reload before publishing.'},409);
    return json({ error: err.message }, 500);
  }
}

export async function DELETE(req) {
  try {
    const D = await db();
    const actor = await requireAdminOrSubAdmin(req, D);
    if (!actor) return json({ error: 'forbidden' }, 403);
    const { searchParams } = new URL(req.url);
    const slug = searchParams.get('slug');
    if (!slug||!Object.hasOwn(DEFAULT_PAGES,slug)) return json({ error: 'invalid slug' }, 400);
    if(POLICY_SLUGS.includes(slug))return json({error:'To restore policy content, publish a new revision in the editor.'},400);
    const col=D.collection('cms_pages'),page=await col.findOne({slug});
    if(page&&(!page._id||await col.findOne({slug,_id:{$ne:page._id}})))return json({error:'Page identity requires reconciliation'},409);
    if(searchParams.get('expectedVersion')!==policyView(slug,page).version)return json({error:'Page changed. Reload before resetting.'},409);
    if(!page)return json({ok:true,reset:true});
    const result=await col.deleteOne({_id:page._id,slug,revision:page.revision??null,title:page.title,content:page.content,updatedAt:page.updatedAt??null});
    if(result.deletedCount!==1)return json({error:'Page changed. Reload before resetting.'},409);
    await logAudit(D,{actorId:actor.id,actorRole:actor.role,action:'cms.reset',target:{slug},ip:ipFromReq(req),ua:req.headers.get('user-agent')});
    return json({ ok: true, reset: true });
  } catch (err) { return json({ error: err.message }, 500); }
}

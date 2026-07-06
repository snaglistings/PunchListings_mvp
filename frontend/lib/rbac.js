/**
 * lib/rbac.js — Role-Based Access Control middleware
 *
 * ROLES (hierarchy):  admin > subAdmin > moderator > pro > client
 *
 * Usage in API routes:
 *   const actor = await requireRole(req, D, ['admin', 'subAdmin']);
 *   if (!actor) return json({ error: 'forbidden' }, 403);
 */
import { getUserFromRequest } from '@/lib/jwt';

export const ROLES = {
  admin:      5,
  subAdmin:   4,
  moderator:  3,
  pro:        2,
  client:     1,
};

/** Minimal permission map — expand as needed */
export const PERMISSIONS = {
  'services.manage':   ['admin', 'subAdmin'],
  'users.manage':      ['admin', 'subAdmin'],
  'credits.grant':     ['admin', 'subAdmin'],
  'credits.purchase':  ['admin', 'subAdmin', 'pro'],
  'leads.create':      ['admin', 'subAdmin', 'pro', 'client'],
  'leads.reveal':      ['admin', 'subAdmin', 'pro'],
  'forum.moderate':    ['admin', 'subAdmin', 'moderator'],
  'cms.manage':        ['admin', 'subAdmin'],
  'broadcast.send':    ['admin', 'subAdmin'],
  'analytics.view':    ['admin', 'subAdmin', 'moderator'],
  'impersonate':       ['admin'],
};

/**
 * requireRole(req, D, roles) → user | null
 * Returns the authenticated user if their role is in `roles`, else null.
 * Falls back to x-actor-id header for backwards-compatibility.
 */
export async function requireRole(req, D, roles = []) {
  // Primary: JWT cookie/Bearer token
  const user = await getUserFromRequest(req, D);
  if (user && roles.includes(user.role)) return user;

  // Fallback: x-actor-id header (DB-verified, no JWT — kept for admin UI compat)
  const actorId = req.headers.get('x-actor-id') || '';
  if (actorId) {
    const u = await D.collection('users').findOne(
      { id: actorId },
      { projection: { _id: 0, password: 0 } }
    );
    if (u && roles.includes(u.role)) return u;
  }
  return null;
}

/** Convenience wrappers */
export async function requireAdmin(req, D) {
  return requireRole(req, D, ['admin']);
}

export async function requireAdminOrSubAdmin(req, D) {
  return requireRole(req, D, ['admin', 'subAdmin']);
}

export async function requireModerator(req, D) {
  return requireRole(req, D, ['admin', 'subAdmin', 'moderator']);
}

/** Check single permission string */
export function can(user, permission) {
  if (!user) return false;
  const allowed = PERMISSIONS[permission] || [];
  return allowed.includes(user.role);
}

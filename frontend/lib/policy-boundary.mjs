// Public routes are explicit so older or newly added private handlers cannot
// silently bypass consent by forgetting to call the shared session guard.
const PUBLIC_AUTH = new Set([
  '/api/auth/login', '/api/auth/signup', '/api/auth/logout',
  '/api/auth/me', '/api/auth/refresh',
  '/api/auth/forgot-password', '/api/auth/reset-password',
  '/api/legal', '/api/tos',
]);
const PUBLIC_READS = [
  /^\/api\/(?:health|ready|stats|cms|settings|industries|services|skills|search|landing-media|leads|jobs|reviews|forum\/posts|pros|pro\/spotlight|map\/jobs|credits\/packages)$/,
  /^\/api\/(?:industries|services|skills|jobs|pros|forum\/posts)\/[^/]+$/,
  /^\/api\/landing-media\/assets\/[^/]+$/,
  /^\/api\/pro\/projects\/[^/]+\/public$/,
  /^\/api\/(?:zips\/(?:lookup|suggest)|og\/pro\/[^/]+)$/,
];

export function needsPolicySession(path, method = 'GET') {
  path = path.replace(/\/+$/, '') || '/';
  if (!path.startsWith('/api/')) return false;
  if (method === 'OPTIONS' || PUBLIC_AUTH.has(path)) return false;
  // Stripe authenticates this callback independently using its signature.
  if (path === '/api/webhook/stripe' && method === 'POST') return false;
  // Offline read-only document access is independently authenticated by a
  // time-limited, document-bound capability. Linked documents remain private.
  if (path === '/api/shared-documents' && method === 'POST') return false;
  if (method === 'GET' && PUBLIC_READS.some(pattern => pattern.test(path))) return false;
  return true;
}

export function policySessionDecision(status) {
  if (!status || typeof status.authenticated !== 'boolean' || typeof status.required !== 'boolean') {
    return {status: 503, code: 'POLICY_STATUS_UNAVAILABLE', error: 'Policy status temporarily unavailable. Please retry.'};
  }
  if (!status.authenticated) {
    return {status: 401, code: 'AUTHENTICATION_REQUIRED', error: 'Sign in to continue.'};
  }
  if (status.required) {
    return {status: 428, code: 'POLICY_ACCEPTANCE_REQUIRED', error: 'Review and accept all three current policies.'};
  }
  return null;
}

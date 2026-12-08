// Public routes are explicit so older or newly added private handlers cannot
// silently bypass authentication by forgetting to call the shared session guard.
// Consent is required by signup, never by this ordinary session boundary.
const PUBLIC_AUTH = new Set([
  '/api/auth/login', '/api/auth/signup', '/api/auth/logout',
  '/api/auth/me', '/api/auth/refresh', '/api/auth/session',
  '/api/auth/forgot-password', '/api/auth/reset-password',
  '/api/legal', '/api/tos',
]);
const PUBLIC_READS = [
  /^\/api\/(?:health|ready|stats|cms|settings|industries|services|skills|trades|search|landing-media|leads|jobs|reviews|forum\/posts|pros|pro\/spotlight|map\/jobs|credits\/packages)$/,
  /^\/api\/(?:industries|services|skills|jobs|pros|forum\/posts)\/[^/]+$/,
  /^\/api\/landing-media\/assets\/[^/]+$/,
  /^\/api\/pro\/projects\/[^/]+\/public$/,
  /^\/api\/(?:zips\/(?:lookup|suggest)|og\/pro\/[^/]+)$/,
];

export function needsPolicySession(path, method = 'GET',guestEnabled=false) {
  path = path.replace(/\/+$/, '') || '/';
  if (!path.startsWith('/api/')) return false;
  if (method === 'OPTIONS' || PUBLIC_AUTH.has(path)) return false;
  // Login/signup are signed-out flows; the exact handlers enforce origin,
  // provider gates, one-time state, nonce and account identity independently.
  if(method==='POST'&&['/api/auth/google/start','/api/auth/google/signup/start'].includes(path))return false;
  if(method==='GET'&&['/api/auth/google/status','/api/auth/google/callback','/api/auth/google/signup/callback'].includes(path))return false;
  // The read-only public source link returns only the qualified business URL.
  if(method==='GET'&&/^\/api\/pros\/[^/]+\/google-business-link$/.test(path))return false;
  // Stripe authenticates this callback independently using its signature.
  if (path === '/api/webhook/stripe' && method === 'POST') return false;
  // Guest submission and verification authenticate by a gated, expiring email capability.
  if(guestEnabled&&method==='POST'&&(path==='/api/leads'||/^\/api\/leads\/[^/]+\/verify-email$/.test(path)))return false;
  // This exact worker POST authenticates with its own scheduler secret.
  if (['/api/internal/payment-receipt-worker','/api/internal/job-posted-worker','/api/internal/dispute-email-worker','/api/internal/lead-email-worker','/api/internal/quote-email-worker','/api/internal/lifecycle-email-worker','/api/internal/communication-email-worker','/api/internal/account-email-worker'].includes(path) && method === 'POST') return false;
  if(path==='/api/pro/spotlight'&&method==='POST')return false; // exact handler authenticates administrator or scheduler secret
  // Offline read-only document access is independently authenticated by a
  // time-limited, document-bound capability. Linked documents remain private.
  if (path === '/api/shared-documents' && method === 'POST') return false;
  if (method === 'GET' && PUBLIC_READS.some(pattern => pattern.test(path))) return false;
  return true;
}

export function policySessionDecision(status) {
  if (!status || typeof status.authenticated !== 'boolean') {
    return {status: 503, code: 'SESSION_STATUS_UNAVAILABLE', error: 'Session status temporarily unavailable. Please retry.'};
  }
  if (!status.authenticated) {
    return {status: 401, code: 'AUTHENTICATION_REQUIRED', error: 'Sign in to continue.'};
  }
  return null;
}

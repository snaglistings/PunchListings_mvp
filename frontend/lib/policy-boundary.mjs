// Public routes are explicit so older or newly added private handlers cannot
// silently bypass authentication by forgetting to call the shared session guard.
// Consent is required by signup, never by this ordinary session boundary.
const PUBLIC_AUTH = new Set([
  '/api/auth/login', '/api/auth/signup', '/api/auth/logout',
  '/api/auth/me', '/api/auth/refresh', '/api/auth/session',
  '/api/auth/forgot-password', '/api/auth/reset-password',
  '/api/legal', '/api/tos',
]);
const PUBLIC_GOOGLE_AUTH = new Map([
  ['/api/auth/google/status', new Set(['GET'])],
  ['/api/auth/google/start', new Set(['POST'])],
  ['/api/auth/google/callback', new Set(['GET'])],
  ['/api/auth/google/signup/start', new Set(['POST'])],
  ['/api/auth/google/signup/callback', new Set(['GET'])],
  ['/api/auth/google/mock/authorize', new Set(['GET'])],
  ['/api/auth/google/business/callback', new Set(['GET'])],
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
  if (method === 'OPTIONS' || PUBLIC_AUTH.has(path) ||
      PUBLIC_GOOGLE_AUTH.get(path)?.has(method)) return false;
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

export function policySessionDecision(status, failureCause = 'SESSION_STATUS_INVALID_PAYLOAD') {
  if (!status || typeof status.authenticated !== 'boolean') {
    const cause = typeof failureCause === 'string' &&
      /^(?:SESSION_LOOKUP_FAILED|SESSION_ENDPOINT_HTTP_[1-5]\d\d|SESSION_STATUS_INVALID_JSON|SESSION_STATUS_INVALID_PAYLOAD|SESSION_PROBE_TIMEOUT|SESSION_PROBE_NETWORK_FAILURE)$/.test(failureCause)
      ? failureCause
      : 'SESSION_STATUS_INVALID_PAYLOAD';
    return {
      status: 503,
      code: 'SESSION_STATUS_UNAVAILABLE',
      cause,
      error: 'Session status temporarily unavailable. Please retry.',
    };
  }
  if (!status.authenticated) {
    return {status: 401, code: 'AUTHENTICATION_REQUIRED', error: 'Sign in to continue.'};
  }
  return null;
}

export async function probePolicySession({fetchImpl, sessionOrigin, headers}) {
  let response;
  try {
    response = await fetchImpl(`${sessionOrigin}/api/auth/session`, {
      headers,
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
  } catch (error) {
    const cause = error?.name === 'TimeoutError' || error?.name === 'AbortError'
      ? 'SESSION_PROBE_TIMEOUT'
      : 'SESSION_PROBE_NETWORK_FAILURE';
    return policySessionDecision(null, cause);
  }

  if (!response.ok) {
    let errorPayload;
    try {
      errorPayload = await response.json();
    } catch {
      return policySessionDecision(null, `SESSION_ENDPOINT_HTTP_${response.status}`);
    }
    return policySessionDecision(
      null,
      errorPayload?.cause || `SESSION_ENDPOINT_HTTP_${response.status}`,
    );
  }

  let sessionStatus;
  try {
    sessionStatus = await response.json();
  } catch {
    return policySessionDecision(null, 'SESSION_STATUS_INVALID_JSON');
  }

  return policySessionDecision(sessionStatus);
}

export async function handlePolicyApiRequest({
  request,
  fetchImpl,
  sessionOrigin,
  guestEnabled = false,
  jsonResponse,
  nextResponse,
}) {
  if (!needsPolicySession(request.nextUrl.pathname, request.method, guestEnabled)) {
    return nextResponse();
  }

  const decision = await probePolicySession({
    fetchImpl,
    sessionOrigin,
    headers: {
      cookie: request.headers.get('cookie') || '',
      authorization: request.headers.get('authorization') || '',
    },
  });
  if (!decision) return nextResponse();

  const {status, ...body} = decision;
  return jsonResponse(body, {status, headers: {'Cache-Control': 'no-store'}});
}

/**
 * GET /api/credits/checkout/status/[sessionId]
 * Thin proxy to the FastAPI Stripe status endpoint.
 * Needed so the Next.js frontend can call /api/credits/checkout/status/...
 * without knowing the backend port.
 */
export async function GET(req, { params }) {
  const { sessionId } = await params;
  // The FastAPI backend handles this directly — same-origin (via proxy), so just forward.
  // In production the ingress routes /api/* to FastAPI which handles this route natively.
  // We provide this Next.js stub as a fallback for direct Next.js calls.
  // Use BACKEND_URL (server-side only) for direct internal FastAPI calls.
  // NEXT_PUBLIC_BACKEND_URL is the public site URL and is not appropriate here.
  const backendUrl = process.env.BACKEND_URL || process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:8001';
  const res = await fetch(`${backendUrl}/api/credits/checkout/status/${sessionId}`, {
    headers: Object.fromEntries([...req.headers.entries()].filter(([k]) => !['host', 'content-length'].includes(k))),
  });
  const data = await res.json();
  return Response.json(data, { status: res.status });
}

const path = require('path');
const BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:8001';

const nextConfig = {
  // Tell Next.js the workspace root so it doesn't get confused by multiple lockfiles
  outputFileTracingRoot: path.join(__dirname, '..'),
  // These directories can contain private backup evidence and local test output.
  // Keep them out of all traced server routes even when tracing from workspace root.
  outputFileTracingExcludes: {
    '/*': [
      '../private-evidence/**/*',
      '../generated-artifacts/**/*',
    ],
  },
  // Allow cross-origin requests from Replit's proxied preview iframe.
  // Using a broad wildcard pattern to cover all Replit preview subdomains.
  allowedDevOrigins: [
    '*.replit.dev',
    '*.repl.co',
    '*.janeway.replit.dev',
    '*.picard.replit.dev',
    '*.kirk.replit.dev',
    '*.spock.replit.dev',
  ],
  images: {
    unoptimized: true,
    remotePatterns: [],
  },
  // Next.js 15: serverComponentsExternalPackages → serverExternalPackages
  serverExternalPackages: ['mongodb'],
  // webpack() is only evaluated during `next build` (NODE_ENV=production).
  // `next dev --turbopack` sets NODE_ENV=development, so the function is never
  // defined in the config object → no "Webpack configured while Turbopack is not" warning.
  ...(process.env.NODE_ENV === 'production' ? {
    webpack(config) {
      // Suppress "Module not found" warnings for optional runtime deps that are
      // intentionally absent (jspdf blocked by Replit CVE policy). The dynamic
      // import in lib/pdf.js is wrapped in try/catch with a graceful fallback.
      config.ignoreWarnings = [
        ...(config.ignoreWarnings || []),
        /Module not found: Can't resolve 'jspdf'/,
        /Module not found: Can't resolve 'jspdf-autotable'/,
      ];
      return config;
    },
  } : {}),

  onDemandEntries: {
    maxInactiveAge: 10000,
    pagesBufferLength: 2,
  },
  async rewrites() {
    // Route FastAPI-specific endpoints to the Python backend (port 8001).
    // These paths are NOT handled by Next.js API routes — FastAPI owns them.
    // This preserves the original architecture where FastAPI was the entry point.
    return {
      beforeFiles: [
        { source: '/api/classify-job', destination: `${BACKEND_URL}/api/classify-job` },
        { source: '/api/credits/packages', destination: `${BACKEND_URL}/api/credits/packages` },
        { source: '/api/credits/checkout', destination: `${BACKEND_URL}/api/credits/checkout` },
        { source: '/api/webhook/stripe', destination: `${BACKEND_URL}/api/webhook/stripe` },
      ],
    };
  },

  async headers() {
    // NOTE: Content-Security-Policy + most security headers are set by
    // /app/frontend/middleware.js per-request (with a fresh nonce). The block
    // below only applies headers that the middleware does NOT touch — namely
    // API CORS headers (the middleware short-circuits on /api). Keeping legacy
    // X-Content-Type-Options and Referrer-Policy here as belt-and-suspenders
    // for /api responses that wouldn't otherwise get them.
    return [
      {
        source: "/api/(.*)",
        headers: [
          { key: "X-Content-Type-Options",       value: "nosniff" },
          { key: "Referrer-Policy",              value: "strict-origin-when-cross-origin" },
          { key: "Access-Control-Allow-Origin",  value: process.env.CORS_ORIGINS || "*" },
          { key: "Access-Control-Allow-Methods", value: "GET, POST, PUT, DELETE, PATCH, OPTIONS" },
          { key: "Access-Control-Allow-Headers", value: "*" },
        ],
      },
    ];
  },
};

// Guard direct `next build` invocations as well as the package build script.
module.exports = (phase) => {
  if (phase === 'phase-production-build') {
    process.env.PUNCHLISTINGS_BUILD = '1';
  }
  return nextConfig;
};

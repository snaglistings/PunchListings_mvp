const nextConfig = {
  // `output: 'standalone'` was removed — we serve via `next start` from supervisor
  // which is incompatible with standalone mode.
  images: {
    unoptimized: true,
  },
  experimental: {
    // Remove if not using Server Components
    serverComponentsExternalPackages: ['mongodb'],
  },
  webpack(config, { dev }) {
    if (dev) {
      config.watchOptions = {
        poll: 2000,
        aggregateTimeout: 300,
        ignored: ['**/node_modules'],
      };
      // CSP blocks 'unsafe-eval'; use cheap-module-source-map instead of
      // the default eval-based devtool so React hydration works in dev mode.
      config.devtool = false;
    }
    return config;
  },
  onDemandEntries: {
    maxInactiveAge: 10000,
    pagesBufferLength: 2,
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

module.exports = nextConfig;

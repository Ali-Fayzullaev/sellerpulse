import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@sellerpulse/shared'],
  poweredByHeader: false,
  devIndicators: false,
  // Deploy: the browser calls /api/* on the site and the site forwards it to the API host,
  // so the refresh cookie stays first-party. Unset locally: the browser calls the API directly.
  async rewrites() {
    const target = process.env.API_PROXY_URL;
    return target
      ? [{ source: '/api/:path*', destination: `${target.replace(/\/+$/, '')}/:path*` }]
      : [];
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          // No framing by other sites (clickjacking).
          { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          // Reset links carry a token: do not leak the full URL to other sites.
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
    ];
  },
};

export default nextConfig;

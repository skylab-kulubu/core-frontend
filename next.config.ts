import type { NextConfig } from 'next';
import { PHASE_DEVELOPMENT_SERVER } from 'next/constants';
import { DEV_VERSION } from './src/lib/modules/registry';

// Off unless the image is built with the playground (see the Dockerfile)
const includePlayground = process.env.NEXT_PUBLIC_INCLUDE_PLAYGROUND === 'true';

// On every response, the Account center's set (its next.config.ts) where the panel can share it.
// The Content Security Policy comes per request from proxy.ts (its nonce). The camera stays the
// panel's own for the door scanner (DoorScanner.tsx); the other powerful features are off.
const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'DENY' },
  {
    key: 'Permissions-Policy',
    value:
      'camera=(self), microphone=(), geolocation=(), payment=(), usb=(), serial=(), hid=(), bluetooth=(), midi=(), display-capture=()',
  },
];

const nextConfig: NextConfig = {
  reactCompiler: true,
  output: 'standalone',
  poweredByHeader: false,
  // skylcn-ui ships ESM only; this also lets next/jest transform it for the tests.
  // Its DataTable (skylcn-ui/data-table) brings TanStack Table, ESM only too
  transpilePackages: [
    '@skylab-kulubu/skylcn-ui',
    '@tanstack/react-table',
    '@tanstack/table-core',
    '@tanstack/react-store',
    '@tanstack/store',
  ],
  // The skylcn-ui playground ships as static files in public/ (see the
  // Dockerfile's playground stage); its pages are the .html files there.
  // Without NEXT_PUBLIC_INCLUDE_PLAYGROUND=true there are no such files, and
  // the app neither rewrites nor serves anything under /playground
  async rewrites() {
    if (!includePlayground) return [];
    return {
      beforeFiles: [],
      afterFiles: [
        { source: '/playground', destination: '/playground.html' },
        { source: '/playground/:path*', destination: '/playground/:path*.html' },
      ],
      fallback: [],
    };
  },
  async headers() {
    const everywhere = [{ source: '/:path*', headers: securityHeaders }];
    if (!includePlayground) return everywhere;
    return [
      ...everywhere,
      ...['/playground', '/playground/:path*', '/playground-assets/:path*'].map((source) => ({
        source,
        headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }],
      })),
    ];
  },
};

// Local development only (`next dev`). The club's edge does not let a page on
// http://localhost:3000 call its hosts cross-origin, so the browser calls this
// dev server on its own origin and the server forwards /sandbox-api/* to the
// sandbox API, never to production. .env.local points the API addresses at
// http://localhost:3000/sandbox-api (README). `next build` never adds this
// rewrite, so the images forward nothing.
const sandboxApi = {
  source: '/sandbox-api/:path*',
  destination: 'https://sandbox-api.yildizskylab.com/:path*',
};

// Addresses the browser calls; one naming a club host sends it there directly
const BROWSER_URLS = [
  'NEXT_PUBLIC_API_URL',
  'NEXT_PUBLIC_CMS_URL',
  'NEXT_PUBLIC_GITHUB_ACTIVITY_URL',
];

/**
 * Runtime modules served by their own dev server: `PANEL_MODULES_DEV=notify=http://localhost:3105`
 * (comma-separated). That build takes the place of the one core names for the app, at an address
 * of the panel's own origin as in production, without a digest (lib/modules/registry.ts).
 */
function devModules() {
  const rows = (process.env.PANEL_MODULES_DEV ?? '')
    .split(',')
    .map((row) => row.trim().match(/^([a-z][a-z0-9-]{0,31})=(https?:\/\/localhost:\d+)\/?$/))
    .filter((row) => row !== null);
  return {
    env: { NEXT_PUBLIC_PANEL_MODULES_DEV: rows.map(([, id]) => id).join(',') },
    rewrites: rows.map(([, id, server]) => ({
      source: `/_mf/${id}/${DEV_VERSION}/:path*`,
      destination: `${server}/:path*`,
    })),
  };
}

export default function config(phase: string): NextConfig {
  if (phase !== PHASE_DEVELOPMENT_SERVER) return nextConfig;
  for (const name of BROWSER_URLS) {
    const value = process.env[name] ?? '';
    if (/^https:\/\/([\w-]+\.)*yildizskylab\.com(\/|$)/.test(value)) {
      console.warn(
        `⚠ ${name}=${value}: the browser would call that host from http://localhost:3000, which the edge does not allow. Use http://localhost:3000/sandbox-api (README).`,
      );
    }
  }
  const modules = devModules();
  const forwarded = [sandboxApi, ...modules.rewrites];
  return {
    ...nextConfig,
    env: modules.env,
    async rewrites() {
      const own = await nextConfig.rewrites!();
      if (Array.isArray(own)) return [...own, ...forwarded];
      return { ...own, afterFiles: [...(own.afterFiles ?? []), ...forwarded] };
    },
  };
}

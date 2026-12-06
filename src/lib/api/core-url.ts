/**
 * core's address, inlined at build time (ghcr.yml builds one image per environment). The browser
 * uses it only for core's public QR images; every call that needs the session goes through the
 * panel's own server (`/api/bff/core`, ADR-0058), which uses it to reach core.
 */
export const CORE_API_URL = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8080').replace(
  /\/+$/,
  '',
);

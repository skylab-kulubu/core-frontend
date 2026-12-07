/** @jest-environment node */
// Every page and API route of the panel, read from src/app itself: none answers without a
// session except the few that must (the sign-in, the health check, CSP reports). A new page
// is checked the day it is added, with no list to keep up to date here.

import { readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { NextRequest } from 'next/server';
import { config, proxy } from '@/proxy';
import { freezeClock, PAST_THE_LIMIT, signedInAgo } from '@/test/server/clock';
import { saveEnv } from '@/test/server/env';

const APP = join(__dirname);

/** The URL a page.tsx or route.ts answers, with a made-up value in each dynamic segment. */
function urlOf(file: string): string {
  const segments = relative(APP, file)
    .split(sep)
    .slice(0, -1)
    .filter((segment) => !/^\(.*\)$/.test(segment))
    .map((segment) => {
      if (/^\[\[\.\.\..+\]\]$/.test(segment)) return 'a/b';
      if (/^\[\.\.\..+\]$/.test(segment)) return 'a/b';
      if (/^\[.+\]$/.test(segment)) return 'x-1';
      return segment;
    });
  return `/${segments.join('/')}`;
}

function entries(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return entries(path);
    return /^(page|route)\.tsx?$/.test(name) ? [path] : [];
  });
}

const URLS = [...new Set(entries(APP).map(urlOf))].sort();

/** The only paths that answer without a session. */
const PUBLIC = [
  '/login',
  '/api/auth/callback',
  '/api/auth/login',
  '/api/auth/logout',
  '/api/auth/me',
  '/api/auth/token',
  '/api/csp-report',
  '/api/health',
];

function visit(path: string, cookie = '') {
  return proxy(new NextRequest(`https://admin.yildizskylab.com${path}`, { headers: { cookie } }));
}

function sentToLogin(response: Response): boolean {
  const location = response.headers.get('location');
  return location !== null && new URL(location).pathname === '/login';
}

/**
 * Routes the proxy never runs for (its matcher leaves them out), because each answers a
 * request without a session itself, with a 401 rather than a redirect to the sign-in page:
 * the panel's own calls to core and Forms (src/app/api/bff, ADR-0058; its route test checks
 * the 401).
 */
const SELF_CHECKED = ['/api/bff/'];
const selfChecked = (path: string) => SELF_CHECKED.some((prefix) => path.startsWith(prefix));

const matchers = config.matcher.map((pattern) => new RegExp(`^${pattern}$`));

describe('a session for every page', () => {
  afterEach(saveEnv('AUTH_COOKIE_SECURE'));

  beforeEach(() => {
    process.env.AUTH_COOKIE_SECURE = 'true';
    freezeClock();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('finds the pages and routes (the walk itself works)', () => {
    expect(URLS.length).toBeGreaterThan(50);
    expect(URLS).toEqual(expect.arrayContaining(['/', '/login', '/dashboard', '/api/health']));
  });

  it.each(URLS.filter((path) => !selfChecked(path)))('the proxy runs for %s', (path) => {
    expect(matchers.some((matcher) => matcher.test(path))).toBe(true);
  });

  it.each(URLS.filter((path) => !PUBLIC.includes(path) && !selfChecked(path)))(
    '%s sends a visitor with no session to /login',
    (path) => {
      expect(sentToLogin(visit(path))).toBe(true);
      expect(sentToLogin(visit(path, '__Host-auth_token=planted'))).toBe(true);
      expect(sentToLogin(visit(path, 'auth_token=planted; session_auth_time=1'))).toBe(true);
      const tooOld = `__Host-auth_token=access-1; __Host-session_auth_time=${signedInAgo(PAST_THE_LIMIT)}`;
      expect(sentToLogin(visit(path, tooOld))).toBe(true);
    },
  );

  it('leaves to themselves only the routes that check the session themselves', () => {
    // Each by its whole path: a new route under one of the prefixes needs a decision here
    expect(URLS.filter(selfChecked)).toEqual(['/api/bff/x-1/a/b']);
    for (const path of URLS.filter(selfChecked)) {
      expect(matchers.some((matcher) => matcher.test(path))).toBe(false);
    }
  });

  it.each(PUBLIC)(
    '%s answers without a session (it checks one itself where it needs to)',
    (path) => {
      expect(sentToLogin(visit(path))).toBe(false);
    },
  );

  it('lets a signed-in admin through to a page', () => {
    const cookie = `__Host-auth_token=access-1; __Host-session_auth_time=${signedInAgo(60)}`;
    expect(sentToLogin(visit('/dashboard', cookie))).toBe(false);
  });

  // Known gap: the proxy matches its public paths by prefix, so a path that only starts
  // like one (/loginx, /api/authx) is public too. No page or route has such a path today
  // (the walk above would show it); the fix is a segment boundary in proxy.ts. When it
  // lands these become ordinary it(...) cases.
  it.failing.each(['/login-yonetim', '/api/authz/x'])(
    '%s, which only starts like a public path, still needs a session',
    (path) => {
      expect(sentToLogin(visit(path))).toBe(true);
    },
  );
});

/**
 * The page a sign-in goes back to. The address comes from the browser at every step (`/login`'s and
 * `/api/auth/login`'s `returnTo`, then the login transaction's cookie), so each step passes it through
 * `safeReturnTo`, the callback included: only a page of the panel comes out, never another site, an
 * API route or the login itself. Pure: the proxy, the pages and the browser use the same check.
 */

export const DEFAULT_RETURN_TO = '/dashboard';

const MAX_LENGTH = 1024;

/**
 * Whole segments of plain characters. The panel's own paths need no more, and without `%`, `\`, `@`,
 * `:` or an empty segment there is nothing a browser or a server could read as another address.
 */
const PAGE_PATH = /^(?:\/[A-Za-z0-9._~-]+)+\/?$/;

/** First segments that are not pages to come back to: the API, the sign-in, the dev server's proxy. */
const NOT_PAGES = new Set(['api', 'login', 'sandbox-api']);

/**
 * The query kept on the way back: what a page shows (its view, filters, page, open row). The rest is
 * dropped, because the way back stands in the login's address and so in the browser's history and the
 * proxy's logs: a search (`q`) may hold a person's name or e-mail, a token lets somebody in. A new
 * parameter is dropped until it is named here. The last group is SkyNotify's, whose pages open in the
 * panel: ids of its records and filters.
 */
const KEPT_PARAMS = new Set([
  'aile',
  'archived',
  'area',
  'asama',
  'bolum',
  'code',
  'compare',
  'donem',
  'ekip',
  'ekle',
  'eventId',
  'from',
  'gorunum',
  'kayit',
  'managed',
  'ownerTeam',
  'page',
  'panel',
  'review',
  'scope',
  'season',
  'session',
  'sezon',
  'size',
  'sort',
  'status',
  'tab',
  'team',
  'to',
  'view',
  'weeks',
  'yarisma',
  'yil',

  'draft',
  'from_approval',
  'from_send',
  'kind',
  'mine',
]);

/** Ids, names of Teams and fonts, dates and lists of them, or empty (the door's `session=`); no `@`, `:` or `/`. */
const KEPT_VALUE = /^[\p{L}\p{N} ._,-]{0,128}$/u;

/**
 * `code` is kept only as a meeting's check-in code, so its QR still works after the sign-in: six
 * digits that stop counting within a minute, and count only for the signed-in person who sends them.
 * Any other code (a sign-in's, say) is dropped.
 */
const CHECK_IN_CODE = /^\d{6}$/;

function keptQuery(query: string): string {
  const given = new URLSearchParams(query);
  const kept = new URLSearchParams();
  for (const name of new Set(given.keys())) {
    const values = given.getAll(name);
    const allowed = name === 'code' ? CHECK_IN_CODE : KEPT_VALUE;
    if (KEPT_PARAMS.has(name) && values.length === 1 && allowed.test(values[0])) {
      kept.set(name, values[0]);
    }
  }
  const text = kept.toString();
  return text ? `?${text}` : '';
}

/**
 * `address` as a page of the panel to go back to (its path and the kept part of its query), or `null`
 * when it is anything else. What comes out passes again unchanged.
 */
export function safeReturnTo(address: string | null | undefined): string | null {
  // Printable ASCII only: browsers drop tabs and newlines from an address before they read it
  if (!address || address.length > MAX_LENGTH || !/^[\x21-\x7e]+$/.test(address)) return null;
  const [beforeHash] = address.split('#', 1);
  const queryAt = beforeHash.indexOf('?');
  const path = queryAt < 0 ? beforeHash : beforeHash.slice(0, queryAt);
  if (!PAGE_PATH.test(path)) return null;
  const segments = path.split('/').slice(1);
  if (segments.includes('.') || segments.includes('..')) return null;
  if (segments[0].startsWith('_') || NOT_PAGES.has(segments[0].toLowerCase())) return null;
  return path + (queryAt < 0 ? '' : keptQuery(beforeHash.slice(queryAt)));
}

/** `path` (`/login`, `/api/auth/login`) carrying `address` as the way back, when it is a safe one. */
export function withReturnTo(path: string, address: string | null | undefined): string {
  const returnTo = safeReturnTo(address);
  if (!returnTo) return path;
  return `${path}${path.includes('?') ? '&' : '?'}returnTo=${encodeURIComponent(returnTo)}`;
}

/** The login, coming back to the page the browser shows now. */
export function loginFromHere(): string {
  return withReturnTo('/login', window.location.pathname + window.location.search);
}

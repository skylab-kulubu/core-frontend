import { CORE_API_URL } from '@/lib/api/core-url';
import { SKYNOTIFY_SHAPES } from '@/lib/bff/skynotify-shapes';

/**
 * Where the panel's server passes the page's calls on (ADR-0058: the page calls core and Forms on
 * its own origin, `/api/bff/{core|forms}/…`, and the server adds the session's token). Only these
 * APIs and their known paths: the route must not become an open proxy to any host or path. Pure,
 * for the tests.
 *
 * - core: every `/v1/…` path, as Duende BFF maps a local prefix to a remote API. core checks each
 *   call against the token itself; a list of core's resources here would break every new screen
 *   that forgot to extend it. `/v1/metrics` is refused in any spelling (internal only: the edge
 *   and core itself answer 404 to a call from outside, this is a third lock).
 * - forms: only the shapes the panel calls today (src/lib/api/skyforms.ts).
 * - skynotify: a product whose screens the panel shows as a module. Only the calls those screens make
 *   (skynotify-shapes.ts), with a token meant for SkyNotify alone (product-tokens.ts).
 * - The CMS: the page no longer calls it (news go through core since #256), so it has no entry.
 *
 * Forms is reached under core's host (`/api/forms`, `/api/admin/forms`), as the page reached it.
 */
export const BFF_PREFIX = '/api/bff';

/** The products whose screens the panel shows as modules; each gets a token of its own. */
export type ProductApi = 'skynotify';

export type BffApi = 'core' | 'forms' | ProductApi;

export type Upstream = { api: BffApi; url: string };

/**
 * 404: no such API or path; 405: the path exists, the method does not (`allow` names the methods
 * it takes, for the `Allow` header RFC 9110 asks of a 405); 400: a path never sent; 503: the
 * server's setting `broken` holds no address, so the product cannot be reached.
 */
export type UpstreamRefusal =
  | { refused: 400 | 404 }
  | { refused: 405; allow: readonly string[] }
  | { refused: 503; broken: string };

/** The methods the BFF routes pass on. */
export const BFF_METHODS: readonly string[] = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'];

/** One path segment: RFC 3986 pchar, at least one character (no empty segments). */
const SEGMENT = "[A-Za-z0-9\\-._~!$&'()*+,;=:@%]+";
const PATH = new RegExp(`^(?:/${SEGMENT})+/?$`);

/**
 * Whether `path` (as the browser encoded it) is one the panel's own code can send: path
 * characters only, no `.` or `..` segment, valid percent-encoding, and no encoded slash, backslash,
 * dot or NUL. The page encodes ids with encodeURIComponent, which never yields those, and no layer
 * between here and the API may decode them into a different path.
 */
export function safePath(path: string): boolean {
  if (!PATH.test(path)) return false;
  if (/%(?![0-9A-Fa-f]{2})/.test(path)) return false;
  if (/%(?:2f|5c|2e|00)/i.test(path)) return false;
  if (path.includes('\\')) return false;
  for (const segment of path.split('/')) {
    if (segment === '.' || segment === '..') return false;
  }
  try {
    decodeURIComponent(path);
  } catch {
    return false;
  }
  return true;
}

const FORM_ID = '[A-Za-z0-9_-]{1,100}';

type FormsShape = { methods: readonly string[]; path: RegExp; upstream?: (path: string) => string };

const FORMS_SHAPES: readonly FormsShape[] = [
  // The form's public meta: its state and its theme (readFormGate, readFormBrand)
  { methods: ['GET', 'HEAD'], path: new RegExp(`^/api/forms/${FORM_ID}/meta$`) },
  // The person's forms (listMyForms). Next.js answers a path ending in a slash with a redirect to
  // the same path without it, so the page sends the list without one and it goes on with one, as
  // Forms has always been called (`GET /api/admin/forms/`).
  { methods: ['GET', 'HEAD'], path: /^\/api\/admin\/forms$/, upstream: (path) => `${path}/` },
  // A form: read, and written back with its new state (setFormGate, readFormTitle)
  { methods: ['GET', 'HEAD', 'PUT'], path: new RegExp(`^/api/admin/forms/${FORM_ID}$`) },
  // A form's answer counts (readFormAnswerCounts)
  { methods: ['GET', 'HEAD'], path: new RegExp(`^/api/admin/forms/${FORM_ID}/metrics$`) },
];

/** A query as the page writes it (URLSearchParams): RFC 3986 query characters, whole encodings. */
const PRODUCT_QUERY = /^\?(?:[A-Za-z0-9\-._~!$&'()*+,;=:@/?]|%[0-9A-Fa-f]{2})*$/;
const MAX_PRODUCT_QUERY = 4096;

/**
 * Whether `search` may go on to a product: known characters, no encoded line break or NUL (nothing
 * the page asks for holds one, and a log or a header written from it could be split), not overlong.
 */
function safeProductQuery(search: string): boolean {
  if (search === '') return true;
  if (search.length > MAX_PRODUCT_QUERY || !PRODUCT_QUERY.test(search)) return false;
  return !/%(?:00|0a|0d)/i.test(search);
}

/** Whether `value` is an address a path can be put behind: http(s), no credentials, no query. */
function isBaseAddress(value: string): boolean {
  if (!URL.canParse(value) || /[?#\s]/.test(value)) return false;
  const { protocol, username, password } = new URL(value);
  return /^https?:$/.test(protocol) && !username && !password;
}

/**
 * SkyNotify's address, without `/v1`: SKYNOTIFY_API_URL when the server has one, else its path under
 * core's host (`/api/skynotify`), where the edge serves it.
 */
function skynotifyBase(coreBase: string): string {
  return process.env.SKYNOTIFY_API_URL || `${coreBase.replace(/\/+$/, '')}/api/skynotify`;
}

/** The path on the API, or a refusal, for `method` and the path after `/api/bff/{api}`. */
function apiPath(api: BffApi, method: string, path: string): string | UpstreamRefusal {
  if (api === 'core') {
    if (!path.startsWith('/v1/')) return { refused: 404 };
    // However it is spelled: core's router ignores case, and a layer may decode `%6D` to `m`
    if (/^\/v1\/metrics(?:[/;]|$)/i.test(decodeURIComponent(path))) return { refused: 404 };
    return path;
  }
  if (api === 'skynotify') {
    const known = SKYNOTIFY_SHAPES.find((candidate) => candidate.path.test(path));
    if (!known) return { refused: 404 };
    return known.methods.includes(method) ? path : { refused: 405, allow: known.methods };
  }
  const shape = FORMS_SHAPES.find((candidate) => candidate.path.test(path));
  if (!shape) return { refused: 404 };
  if (!shape.methods.includes(method)) return { refused: 405, allow: shape.methods };
  return shape.upstream ? shape.upstream(path) : path;
}

/**
 * Where a call to `pathname` (the request's path, still percent-encoded, starting with
 * `/api/bff/`) with `search` (its query, `?…` or empty) goes, or why it does not. The address is
 * built on `base` (core's, CORE_API_URL; SkyNotify's is skynotifyBase) and checked again once parsed:
 * same origin, and the path exactly as allowed, so no parser between can move it.
 */
export function upstreamFor(
  method: string,
  pathname: string,
  search: string,
  base: string = CORE_API_URL,
): Upstream | UpstreamRefusal {
  const match = /^\/api\/bff\/(core|forms|skynotify)(\/.*)$/.exec(pathname);
  if (!match) return { refused: 404 };
  const api = match[1] as BffApi;
  const path = match[2];
  if (!safePath(path)) return { refused: 400 };
  if (!BFF_METHODS.includes(method)) return { refused: 405, allow: BFF_METHODS };
  const target = apiPath(api, method, path);
  if (typeof target !== 'string') return target;
  if (api === 'skynotify') {
    if (!safeProductQuery(search)) return { refused: 400 };
    const own = process.env.SKYNOTIFY_API_URL;
    if (own && !isBaseAddress(own)) return { refused: 503, broken: 'SKYNOTIFY_API_URL' };
    base = skynotifyBase(base);
  }

  let root: URL;
  let url: URL;
  try {
    root = new URL(base);
    url = new URL(`${base.replace(/\/+$/, '')}${target}${search === '?' ? '' : search}`);
  } catch {
    return { refused: 404 };
  }
  const rootPath = root.pathname.replace(/\/+$/, '');
  if (url.origin !== root.origin || url.pathname !== `${rootPath}${target}`) {
    return { refused: 400 };
  }
  return { api, url: url.toString() };
}

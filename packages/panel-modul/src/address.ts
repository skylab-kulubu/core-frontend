/** An address a module may not use: outside its own pages or its product's own API. */
export class PanelModuleAddressError extends Error {
  readonly address: string;

  constructor(address: unknown, reason: string) {
    super(`panel module address refused (${reason}): ${String(address)}`);
    this.name = 'PanelModuleAddressError';
    this.address = String(address);
  }
}

/** One path segment: RFC 3986 pchar, at least one character (so no `//host`). */
const SEGMENT = "[A-Za-z0-9\\-._~!$&'()*+,;=:@%]+";
const PATH = new RegExp(`^/(?:${SEGMENT}(?:/${SEGMENT})*/?)?$`);

/** Only to parse an address with; nothing is ever sent there. */
const ORIGIN = 'https://panel.invalid';

/** Why `path` (percent-encoded, no query) is not a plain absolute path; null when it is. */
function pathProblem(path: string): string | null {
  if (!path.startsWith('/')) return 'it does not start with /';
  if (!PATH.test(path)) return 'it is not a plain path';
  // encodeURIComponent never writes an encoded dot or NUL; an encoded slash or backslash could
  // become another path in a layer that decodes it
  if (/%(?:2f|5c|2e|00)/i.test(path)) return 'an encoded slash, backslash, dot or NUL';
  if (path.split('/').some((segment) => segment === '.' || segment === '..')) {
    return 'a . or .. segment';
  }
  try {
    decodeURIComponent(path);
  } catch {
    return 'broken percent-encoding';
  }
  return null;
}

/**
 * `to`, written from the module's root, as an address under `base` (`/notify`,
 * `/api/bff/skynotify`). The text is checked first, then once more as the browser parses it, so
 * nothing in it can lead out of `base`.
 */
export function addressUnder(base: string, to: string, allowHash: boolean): string {
  if (typeof to !== 'string') throw new PanelModuleAddressError(to, 'it is not a string');
  const end = to.search(/[?#]/);
  const path = end === -1 ? to : to.slice(0, end);
  const rest = end === -1 ? '' : to.slice(end);
  const problem = pathProblem(path);
  if (problem) throw new PanelModuleAddressError(to, problem);
  if (!allowHash && rest.includes('#')) throw new PanelModuleAddressError(to, 'a #fragment');

  const pathname = path === '/' ? base : `${base}${path}`;
  const url = new URL(`${pathname}${rest}`, ORIGIN);
  if (url.origin !== ORIGIN || url.pathname !== pathname) {
    throw new PanelModuleAddressError(to, 'it leads out of the module');
  }
  return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * The part of the panel's `pathname` after the module's `prefix`, from the module's root; null for
 * a page of someone else or an address no module helper would write.
 */
export function pathInside(prefix: string, pathname: string): string | null {
  if (pathname === prefix) return '/';
  if (!pathname.startsWith(`${prefix}/`)) return null;
  const inside = pathname.slice(prefix.length);
  return pathProblem(inside) ? null : inside;
}

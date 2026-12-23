import type { ShellApp } from './api/shell';
import { clubConsoleLinks } from './club-switcher';
import { moduleOf } from './modules/registry';

/**
 * The launcher on the brand at the top left (skylcn-ui SidebarBrand `consoles`), from core's
 * GET /v1/users/me/shell: the SKY LAB apps the person may open, in the catalogue's order, at this
 * deployment's addresses. Every console reads the same list (core docs/shell.md), so Yönetim,
 * Forms, Notify, Mail and Hesap merkezi switch to one another the same way.
 *
 * Until core answers, and whenever it cannot be read (an older core without the route, 401, 5xx,
 * a timeout, a malformed body), the switcher keeps the three consoles it listed for everyone
 * before (club-switcher.ts): the panel's menu never goes away.
 */

/** This console's id among core's apps. */
export const SELF_APP_ID = 'admin';

/** The catalogue's order (core config/shell-apps.json), to put the panel's own row in its place. */
export const CATALOG_ORDER: readonly string[] = ['admin', 'forms', 'notify', 'mail', 'account'];

const APP_ID = /^[a-z][a-z0-9-]{0,31}$/;

const text = (value: unknown, max: number): string | undefined =>
  typeof value === 'string' && value.trim() !== '' && value.length <= max
    ? value.trim()
    : undefined;

/** An absolute http(s) address; undefined for anything else (no `javascript:` link in a menu). */
function webUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  try {
    const { protocol } = new URL(value);
    return protocol === 'https:' || protocol === 'http:' ? value : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The apps in core's answer; null when it is not one (no `apps` list). An app without an id, a
 * name or an http(s) address is left out, as is a second app with the same id.
 */
export function shellAppsFrom(body: unknown): ShellApp[] | null {
  if (!body || typeof body !== 'object') return null;
  const { apps } = body as { apps?: unknown };
  if (!Array.isArray(apps)) return null;
  const seen = new Set<string>();
  const read: ShellApp[] = [];
  for (const raw of apps) {
    if (!raw || typeof raw !== 'object') continue;
    const app = raw as Record<string, unknown>;
    const id = typeof app.id === 'string' && APP_ID.test(app.id) ? app.id : undefined;
    const name = text(app.name, 64);
    const url = webUrl(app.url);
    if (!id || !name || !url || seen.has(id)) continue;
    seen.add(id);
    const description = text(app.description, 120);
    const icon = text(app.icon, 64);
    const pages = moduleOf({ id, name }, app.module);
    read.push({
      id,
      name,
      url,
      ...(description ? { description } : {}),
      ...(icon ? { icon } : {}),
      ...(pages ? { module: pages } : {}),
    });
  }
  return read;
}

/**
 * Core's answer. `incomplete`: Keycloak did not tell core in time who may open one or more apps
 * (core docs/shell.md), so an app missing from it may still be the person's. A core that does not
 * say so is taken at its word.
 */
export type ShellAnswer = Readonly<{ apps: ShellApp[]; incomplete: boolean }>;

/** Core's answer; null when it is not one (shellAppsFrom). */
export function shellAnswerFrom(body: unknown): ShellAnswer | null {
  const apps = shellAppsFrom(body);
  return apps && { apps, incomplete: (body as { incomplete?: unknown }).incomplete === true };
}

const rank = (id: string) => {
  const at = CATALOG_ORDER.indexOf(id);
  return at === -1 ? CATALOG_ORDER.length : at;
};

/**
 * The switcher's apps: core's list with the panel's own row in it (in its catalogue place when
 * core left it out: the door staff of one Event open the panel without core counting them), or,
 * with no list from core (`null`), the three consoles of before.
 */
export function launcherApps(apps: readonly ShellApp[] | null): ShellApp[] {
  const fallback = clubConsoleLinks();
  if (apps === null) return fallback;
  if (apps.some((app) => app.id === SELF_APP_ID)) return [...apps];
  const self = fallback.find((app) => app.id === SELF_APP_ID)!;
  const at = apps.findIndex((app) => rank(app.id) > rank(SELF_APP_ID));
  return at === -1 ? [...apps, self] : [...apps.slice(0, at), self, ...apps.slice(at)];
}

/**
 * The runtime modules of core's launcher answer: an app of GET /v1/users/me/shell carries `module`
 * when its admin pages run inside the panel (core docs/shell.md, "Runtime modules"). core sends it
 * only to a person who may open the app. Pure: the server and the browser read the same way.
 */
export type PanelModule = Readonly<{
  /** The app's id among core's apps: `notify`. */
  id: string;
  /** The app's name, over the module's section until its own menu names it. */
  name: string;
  /** `/notify`; null when core's prefix is not one the panel can give (`refused`). */
  prefix: string | null;
  /** The major version of the contract the module is written for (packages/panel-modul). */
  contract: number;
  /** The module's build: `sha-1b2c3d4`. */
  version: string;
  /** `/_mf/notify/sha-1b2c3d4/remoteEntry.js`, on the panel's own origin. */
  entry: string;
  /** `sha384-…` of the entry file. */
  integrity: string;
  /** Why the panel does not load it; it is shown like a module that did not load. */
  refused?: string;
}>;

/**
 * The first path segments the panel keeps for itself. The same list as core's `reservedPrefixes`
 * (core-backend internal/shell/modules.go), which refuses such a prefix at startup: a new top page
 * of the panel goes into both. registry.test.ts compares this one with the panel's real routes.
 */
export const RESERVED_SEGMENTS: ReadonlySet<string> = new Set([
  'access-reviews',
  'admin',
  'announcements',
  'api',
  'apps',
  'certificates',
  'competitors',
  'dashboard',
  'events',
  'fonts',
  'groups',
  'handoff-targets',
  'login',
  'logout',
  'management-memberships',
  'map',
  'map-regions',
  'media',
  'memberships',
  'my-teams',
  'my-work',
  'news',
  'playground',
  'playground-assets',
  'problem-reports',
  'qr',
  'sandbox-api',
  'seasons',
  'series',
  'sessions',
  'subject-requests',
  'teams',
  'urls',
  'users',
]);

const PREFIX = /^\/[a-z][a-z0-9-]{0,39}$/;
const VERSION = /^sha-[0-9a-f]{7}$/;
// 48 bytes in base64: 64 characters, no padding
const INTEGRITY = /^sha384-[A-Za-z0-9+/]{64}$/;

/** Whether a module's pages may live under `prefix`: one segment that is not the panel's own. */
export function isModulePrefix(prefix: unknown): prefix is string {
  return (
    typeof prefix === 'string' && PREFIX.test(prefix) && !RESERVED_SEGMENTS.has(prefix.slice(1))
  );
}

/** The one address a module's build may have; anything else is never requested. */
export function moduleEntry(id: string, version: string): string {
  return `/_mf/${id}/${version}/remoteEntry.js`;
}

/**
 * The version of a module served by its own dev server (`PANEL_MODULES_DEV`, next.config.ts):
 * only `next dev` knows it, and only there a module goes without a digest.
 */
export const DEV_VERSION = 'sha-0000000';

function devModuleIds(): string[] {
  // Inlined at build time: the images drop this branch
  if (process.env.NODE_ENV !== 'development') return [];
  return (process.env.NEXT_PUBLIC_PANEL_MODULES_DEV ?? '').split(',').filter(Boolean);
}

/**
 * The module of one of core's apps; undefined when it has none. A module the panel must not load
 * (another address, no digest, the panel's own path) is kept with the reason, so its place says
 * that it did not load.
 */
export function moduleOf(app: { id: string; name: string }, raw: unknown): PanelModule | undefined {
  const { id, name } = app;
  if (devModuleIds().includes(id)) {
    const entry = moduleEntry(id, DEV_VERSION);
    return { id, name, prefix: `/${id}`, contract: 1, version: DEV_VERSION, entry, integrity: '' };
  }
  if (raw === undefined || raw === null) return undefined;
  const read = typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const text = (value: unknown) => (typeof value === 'string' ? value : '');
  const version = text(read.version);
  const entry = text(read.entry);
  const integrity = text(read.integrity);
  const prefix = isModulePrefix(read.prefix) ? read.prefix : null;
  const refused =
    prefix === null
      ? 'prefix'
      : !VERSION.test(version)
        ? 'version'
        : entry !== moduleEntry(id, version)
          ? 'entry'
          : !INTEGRITY.test(integrity)
            ? 'integrity'
            : undefined;
  return {
    id,
    name,
    prefix,
    contract: typeof read.contract === 'number' ? read.contract : 0,
    version,
    entry,
    integrity,
    ...(refused ? { refused } : {}),
  };
}

/** The module of `apps` whose pages are under `prefix`; null when none is. */
export function moduleAt(
  apps: readonly { module?: PanelModule }[],
  prefix: string,
): PanelModule | null {
  return apps.find((app) => app.module?.prefix === prefix)?.module ?? null;
}

/**
 * The name a product's module and API go by on the panel's side: the container the module's build
 * declares (`name` of its federation plugin) and its calls' path (`/api/bff/skynotify/…`). The
 * app's id unless the product has another.
 */
const PRODUCT: Readonly<Record<string, string>> = { notify: 'skynotify' };

export function moduleProduct(id: string): string {
  return Object.hasOwn(PRODUCT, id) ? PRODUCT[id] : id;
}

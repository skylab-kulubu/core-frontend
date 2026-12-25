/**
 * What the panel notes about a product's module: which build loaded or broke, at which step, in
 * how long and with what kind of error. Never who it happened to, on which address, or the error's
 * own words. The page and the panel's server read the same lists.
 */

/** `menu` and `app`: loading that part. `links`: the menu's links. `draw`: its page. `module`: what the module reports itself. */
export const MODULE_STAGES = ['menu', 'app', 'links', 'draw', 'module'] as const;
export type ModuleStage = (typeof MODULE_STAGES)[number];

/**
 * `refused`: the panel does not load the record. `script`: a file did not come, or not with the
 * digest the record names (the browser does not say which). `code`: the module's code threw.
 */
export const MODULE_ERRORS = ['refused', 'timeout', 'script', 'code', 'other'] as const;
export type ModuleErrorKind = (typeof MODULE_ERRORS)[number];

export type ModuleEvent = Readonly<{
  module: string;
  /** The build; `unknown` when the record names none the panel can read. */
  version: string;
  stage: ModuleStage;
  /** How long loading took, or how long until it failed. */
  ms?: number;
  /** Absent when the part loaded. */
  error?: ModuleErrorKind;
}>;

/** One module's last 24 hours. */
export type ModuleHealth = Readonly<{
  module: string;
  loads: number;
  failedLoads: number;
  /** Errors after loading: the links, drawing, the module's own. */
  errors: number;
  /** Of the loads that succeeded; null without one. */
  medianMs: number | null;
  last: Readonly<{
    at: string;
    version: string;
    stage: ModuleStage;
    error: ModuleErrorKind;
  }> | null;
}>;

/** `since`: 24 hours ago; later when the server started, or let old events go, after that. */
export type ModuleHealthAnswer = Readonly<{ since: string; modules: ModuleHealth[] }>;

export const MODULE_REPORTS_PATH = '/api/module-reports';

const MODULE_ID = /^[a-z][a-z0-9-]{0,31}$/;
const VERSION = /^sha-[0-9a-f]{7}$/;
const MAX_MS = 120_000;

export const isLoading = (stage: ModuleStage) => stage === 'menu' || stage === 'app';

/** The event in a request's body with its known fields alone; null when it is not one. */
export function moduleEventFrom(body: unknown): ModuleEvent | null {
  if (!body || typeof body !== 'object') return null;
  const { module, version, stage, ms, error } = body as Record<string, unknown>;
  if (typeof module !== 'string' || !MODULE_ID.test(module)) return null;
  if (!MODULE_STAGES.some((known) => known === stage)) return null;
  if (error !== undefined && !MODULE_ERRORS.some((known) => known === error)) return null;
  // Only a load can succeed; anything else is reported because it broke
  if (error === undefined && !isLoading(stage as ModuleStage)) return null;
  return {
    module,
    version: typeof version === 'string' && VERSION.test(version) ? version : 'unknown',
    stage: stage as ModuleStage,
    ...(typeof ms === 'number' && ms >= 0 ? { ms: Math.min(Math.round(ms), MAX_MS) } : {}),
    ...(error === undefined ? {} : { error: error as ModuleErrorKind }),
  };
}

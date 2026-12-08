import { BFF_CORE_PATH, bffFetch, CORE_API_URL } from '@/lib/api/core';

/**
 * The club's GitHub activity for the dashboard. core serves it
 * (`GET /v1/dashboard/github-activity`) in this shape; the dashboard reads it
 * at NEXT_PUBLIC_GITHUB_ACTIVITY_URL's path on core and hides the section
 * while that is unset. Private repositories only count in the totals, never by name.
 */
export type GithubActivity = {
  /** The organisation's login, such as "skylab-kulubu". */
  org: string;
  /** When the figures were gathered (ISO 8601); they may be a few minutes old. */
  generatedAt: string;
  /** The window the figures cover: its first day (ISO 8601) and its length. */
  window: { since: string; days: number };
  totals: {
    /** Commits on default branches in the window, private ones included. */
    commits: number;
    /** The same for the window before, for the change. */
    commitsPrevious: number;
    mergedPullRequests: number;
    openPullRequests: number;
    /** People with a commit or a merged pull request in the window. */
    activeContributors: number;
    /**
     * Private repositories with activity in the window and their commits; no
     * names. Left out while fewer than two are active, so one is never given away.
     */
    privateRepositories?: { active: number; commits: number };
  };
  /** Core answered its last good read because GitHub could not be read just now. */
  stale?: boolean;
  /** GitHub's answer was cut short, so the figures may be low. */
  truncated?: boolean;
  /** Public repositories with activity in the window, most active first. */
  repositories: GithubRepository[];
  /** Recent public happenings, newest first. */
  events: GithubEvent[];
};

export type GithubRepository = {
  name: string;
  url: string;
  description?: string | null;
  language?: string | null;
  /** Last push (ISO 8601). */
  pushedAt: string;
  commits: number;
  /** Commits per day across the window, oldest first; `window.days` long. */
  commitsByDay: number[];
  openPullRequests: number;
  /** The people behind the window's commits, most commits first. */
  contributors: { login: string; avatarUrl: string; commits: number }[];
};

export type GithubEvent = {
  kind: 'pull_request_merged' | 'release';
  repository: string;
  title: string;
  url: string;
  author?: string | null;
  /** When it happened (ISO 8601). */
  at: string;
};

/**
 * The endpoint's path (and query) on core, which the panel's server calls with the session's
 * token (`/api/bff/core`, ADR-0058); `null` when it is unset or not an address on core.
 */
export function githubActivityPath(
  endpoint: string | undefined = process.env.NEXT_PUBLIC_GITHUB_ACTIVITY_URL,
  core: string = CORE_API_URL,
): string | null {
  if (!endpoint) return null;
  try {
    const url = new URL(endpoint);
    const base = new URL(core);
    const basePath = base.pathname.replace(/\/+$/, '');
    if (url.origin !== base.origin || !url.pathname.startsWith(`${basePath}/v1/`)) return null;
    return `${url.pathname.slice(basePath.length)}${url.search}`;
  } catch {
    return null;
  }
}

const PATH = githubActivityPath();

export const githubActivityConfigured = PATH !== null;

/**
 * The activity, or null while no endpoint is configured or the caller may not
 * see it (core opens it to ADMIN, YK and DK only). Through the panel's server,
 * which adds the session's token.
 */
export async function fetchGithubActivity(signal?: AbortSignal): Promise<GithubActivity | null> {
  if (!PATH) return null;
  const response = await bffFetch(`${BFF_CORE_PATH}${PATH}`, { signal }, {});
  if (response.status === 401 || response.status === 403) return null;
  if (!response.ok) throw new Error(`GitHub etkinliği alınamadı (${response.status})`);
  const body: unknown = await response.json();
  // An answer of another shape hides the section instead of breaking the dashboard
  const data = body as Partial<GithubActivity> | null;
  if (
    !data ||
    typeof data !== 'object' ||
    typeof data.totals?.commits !== 'number' ||
    !Array.isArray(data.repositories) ||
    !Array.isArray(data.events) ||
    typeof data.window?.days !== 'number'
  ) {
    throw new Error('GitHub etkinliği beklenmeyen biçimde geldi');
  }
  return data as GithubActivity;
}

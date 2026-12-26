import { noteSessionEnded } from '@/lib/auth/session-ended';
import { noteTokenTag, TOKEN_TAG_HEADER } from '@/lib/auth/session-renewal';
import { ADMIN_REQUEST_HEADER, ADMIN_REQUEST_VALUE } from '@/lib/bff/request-guard';
import { clearCoreReads, keptRead, type CoreAnswer } from './core-read-cache';

export { CORE_API_URL } from './core-url';

/**
 * Where the page sends core's and Forms' calls: the panel's own server, which puts the session's
 * token on them (ADR-0058, src/app/api/bff). The page never holds a token.
 */
export const BFF_CORE_PATH = '/api/bff/core';
export const BFF_FORMS_PATH = '/api/bff/forms';

/** What a problem+json answer says beyond its status and title. */
export type ProblemDetails = {
  /** Core's stable, snake_case problem code, such as `media_too_large`. */
  code?: string;
  detail?: string;
  /** The problem's extension fields, such as `maxBytes` or `retryAfterSeconds`. */
  fields?: Record<string, unknown>;
};

const STANDARD_PROBLEM_FIELDS = new Set(['type', 'title', 'status', 'detail', 'instance', 'code']);

export class ProblemError extends Error {
  status: number;
  title: string;
  code?: string;
  detail?: string;
  fields: Record<string, unknown>;

  constructor(status: number, title: string, details: ProblemDetails = {}) {
    super(title);
    this.status = status;
    this.title = title;
    this.code = details.code;
    this.detail = details.detail;
    this.fields = details.fields ?? {};
  }
}

/**
 * core's codes that say no more than their status (docs/problem-codes.md "Any route"): sent where
 * no reason has a code of its own, and by the routes of an older core not at all. The two of the
 * sign-in gate (the caller's account or Groups could not be read) are as passing as a bare 503.
 */
const STATUS_CODES: Readonly<Record<number, readonly string[]>> = {
  400: ['bad_request'],
  401: ['token_missing', 'unauthorized'],
  403: ['forbidden'],
  404: ['not_found', 'route_not_found'],
  405: ['method_not_allowed'],
  500: ['internal_error'],
  503: ['service_unavailable', 'account_check_unavailable', 'groups_unavailable'],
};

/**
 * The error for a failed response whose body is `text`: a problem+json body
 * gives its title (or, without one, its detail), code, detail and extension
 * fields; any other body gives `HTTP <status>`. A code that only repeats the
 * status is left out, so an error without a code means the same from any core.
 */
export function problemFromResponse(status: number, text: string): ProblemError {
  let body: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      body = parsed as Record<string, unknown>;
    }
  } catch {}
  const code =
    typeof body.code === 'string' && !STATUS_CODES[status]?.includes(body.code)
      ? body.code
      : undefined;
  const detail = typeof body.detail === 'string' ? body.detail : undefined;
  const title = (typeof body.title === 'string' && body.title) || detail || `HTTP ${status}`;
  const fields: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(body)) {
    if (!STANDARD_PROBLEM_FIELDS.has(name)) fields[name] = value;
  }
  return new ProblemError(status, title, { code, detail, fields });
}

/**
 * A call through the panel's server (`/api/bff/…`): on this origin, with the session's cookies and
 * the header the BFF requires of the page's own calls (request-guard.ts). Its answer names the
 * token the server used, so the page learns when the session was renewed (session-renewal.ts); a
 * 401 of the server itself sends the page to the login (session-ended.ts).
 */
export async function bffFetch(
  url: string,
  init: RequestInit,
  headers: Record<string, string>,
): Promise<Response> {
  const res = await fetch(url, {
    ...init,
    credentials: 'same-origin',
    headers: { ...headers, [ADMIN_REQUEST_HEADER]: ADMIN_REQUEST_VALUE },
  });
  const tag = typeof res.headers?.get === 'function' ? res.headers.get(TOKEN_TAG_HEADER) : null;
  noteTokenTag(tag);
  // The server's own 401 (no token went out, so no tag): the session is over, sign in again.
  // core's 401s (a ticket's QR, say) pass the tag and are the screen's to show.
  if (res.status === 401 && !tag) noteSessionEnded();
  return res;
}

/** The seconds of a refusal's Retry-After; undefined without one. */
function retryAfterOf(res: Response): number | undefined {
  const wait = typeof res.headers?.get === 'function' ? res.headers.get('Retry-After') : null;
  return wait && /^\d+$/.test(wait) ? Number(wait) : undefined;
}

/** The ProblemError of a refused call; some refusals say the wait in the header alone. */
function refusal(status: number, text: string, retryAfter?: number): ProblemError {
  const problem = problemFromResponse(status, text);
  if (retryAfter !== undefined) problem.fields.retryAfterSeconds ??= retryAfter;
  return problem;
}

/**
 * A core request: JSON in and out, problem+json errors as ProblemError. A plain GET shares a
 * running or recent identical read (core-read-cache.ts); any other method drops those once it
 * ends. `cache: 'no-store'` always reads core.
 */
export async function coreFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method ?? 'GET').toUpperCase();
  const send = async (): Promise<CoreAnswer> => {
    const headers: Record<string, string> = {};
    if (typeof init.body === 'string') {
      headers['Content-Type'] = 'application/json';
    }
    if (init.headers) {
      Object.assign(headers, init.headers as Record<string, string>);
    }
    const res = await bffFetch(`${BFF_CORE_PATH}${path}`, init, headers);
    return {
      status: res.status,
      text: res.status === 204 ? '' : await res.text(),
      retryAfter: retryAfterOf(res),
    };
  };
  let answer: CoreAnswer;
  if (method === 'GET' || method === 'HEAD') {
    const shared = method === 'GET' && !init.signal && !init.headers && init.cache !== 'no-store';
    answer = shared ? await keptRead(path, send) : await send();
  } else {
    try {
      answer = await send();
    } finally {
      clearCoreReads();
    }
  }
  if (answer.status === 204) {
    return undefined as T;
  }
  if (answer.status < 200 || answer.status >= 300) {
    throw refusal(answer.status, answer.text, answer.retryAfter);
  }
  if (!answer.text) return undefined as T;
  return JSON.parse(answer.text) as T;
}

export async function coreFetchBlob(path: string, init: RequestInit = {}): Promise<Blob> {
  const res = await bffFetch(`${BFF_CORE_PATH}${path}`, init, {
    ...(init.headers as Record<string, string> | undefined),
  });
  if (!res.ok) {
    throw refusal(res.status, await res.text(), retryAfterOf(res));
  }
  return res.blob();
}

/**
 * A core request whose answer is a file: JSON in, the Response out (its body unread), problem+json
 * errors as ProblemError.
 */
export async function coreFetchResponse(path: string, init: RequestInit = {}): Promise<Response> {
  const res = await bffFetch(`${BFF_CORE_PATH}${path}`, init, {
    ...(typeof init.body === 'string' ? { 'Content-Type': 'application/json' } : {}),
    ...(init.headers as Record<string, string> | undefined),
  });
  if (!res.ok) {
    throw problemFromResponse(res.status, await res.text());
  }
  return res;
}
